import api, { assumeTrustedRoute, route } from "@forge/api";
import type { Route } from "@forge/api";
import type { Actor, JiraTarget } from "../core/types";
import type { IssueInput, JiraClient } from "../services/deps";
import { UserError } from "../services/deps";

type Json = Record<string, unknown>;

interface Reply {
  status: number;
  body: Json;
}

async function call(path: Route, method = "GET", body?: unknown): Promise<Reply> {
  const response = await api.asUser().requestJira(path, {
    method,
    headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let parsed: unknown = {};
  try {
    parsed = text === "" ? {} : JSON.parse(text);
  } catch {
    parsed = { message: text.slice(0, 300) };
  }
  return { status: response.status, body: Array.isArray(parsed) ? { values: parsed } : asJson(parsed) };
}

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asJson(value: unknown): Json {
  return isJson(value) ? value : {};
}
function asList(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isJson) : [];
}
function asText(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function describe(body: Json): string {
  const messages = Array.isArray(body.errorMessages) ? body.errorMessages.map(asText) : [];
  const fields = Object.entries(asJson(body.errors)).map(([field, message]) => `${field}: ${asText(message)}`);
  return [...messages, ...fields, asText(body.message)].filter((part) => part !== "").join(" ");
}

function ensure(reply: Reply, doing: string): Json {
  if (reply.status >= 200 && reply.status < 300) return reply.body;
  const detail = describe(reply.body);
  throw new UserError(`Jira could not ${doing} (${reply.status}).${detail ? ` ${detail}` : ""}`);
}

const TEAM_FIELD = "com.atlassian.jira.plugin.system.customfieldtypes:atlassian-team";

async function teamField(projectId: string, typeId: string): Promise<string | null> {
  const reply = await call(route`/rest/api/3/issue/createmeta/${projectId}/issuetypes/${typeId}?maxResults=200`);
  if (reply.status !== 200) return null;
  const field = asList(reply.body.fields).find((entry) => asJson(entry.schema).custom === TEAM_FIELD);
  return field ? asText(field.fieldId) || asText(field.key) : null;
}

async function fieldsOf(issue: IssueInput): Promise<Json> {
  const team = issue.teamId ? await teamField(issue.projectId, issue.typeId) : null;
  return {
    project: { id: issue.projectId },
    issuetype: { id: issue.typeId },
    summary: issue.summary,
    description: issue.description,
    labels: issue.labels,
    ...(issue.parentKey ? { parent: { key: issue.parentKey } } : {}),
    ...(issue.assigneeId ? { assignee: { id: issue.assigneeId } } : {}),
    ...(team && issue.teamId ? { [team]: issue.teamId } : {}),
  };
}

async function projectTarget(project: Json): Promise<JiraTarget | null> {
  const key = asText(project.key);
  const reply = await call(route`/rest/api/3/issue/createmeta/${key}/issuetypes?maxResults=200`);
  const types = asList(reply.body.issueTypes);
  const subtask = types.find((type) => type.subtask === true);
  const standard = types.filter((type) => type.subtask !== true && Number(type.hierarchyLevel ?? 0) === 0);
  const parent = standard.find((type) => asText(type.untranslatedName) === "Task" || asText(type.name) === "Task") ?? standard[0];
  if (!parent) return null;
  return {
    projectId: asText(project.id), projectKey: key, projectName: asText(project.name),
    parentTypeId: asText(parent.id), subtaskTypeId: subtask ? asText(subtask.id) : null,
  };
}

function person(user: Json): Actor {
  return { id: asText(user.accountId), name: asText(user.displayName) };
}

export class ForgeJira implements JiraClient {
  private current: Promise<Actor> | null = null;

  me(): Promise<Actor> {
    this.current ??= call(route`/rest/api/3/myself`).then((reply) => person(ensure(reply, "read your profile")));
    return this.current;
  }

  async create(issue: IssueInput): Promise<string> {
    return asText(ensure(await call(route`/rest/api/3/issue`, "POST", { fields: await fieldsOf(issue) }), "create the work item").key);
  }

  async createMany(issues: IssueInput[]): Promise<{ keys: (string | null)[]; error: string | null }> {
    const issueUpdates = await Promise.all(issues.map(async (issue) => ({ fields: await fieldsOf(issue) })));
    const reply = await call(route`/rest/api/3/issue/bulk`, "POST", { issueUpdates });
    const failures = asList(reply.body.errors);
    const created = asList(reply.body.issues).map((issue) => asText(issue.key));
    if (created.length === 0 && failures.length === 0) ensure(reply, "create the sub-tasks");
    const failed = new Set(failures.map((failure) => Number(failure.failedElementNumber)));
    // Jira lists created issues in request order and names the failed positions separately.
    const keys = issues.map((_, index) => (failed.has(index) ? null : (created.shift() ?? null)));
    const first = failures[0];
    return { keys, error: first ? describe(asJson(first.elementErrors)) || "Jira refused some sub-tasks." : null };
  }

  async childrenOf(parentKey: string): Promise<{ key: string; summary: string }[]> {
    const body = ensure(await call(route`/rest/api/3/issue/${parentKey}?fields=subtasks,issuelinks`), "read the parent work item");
    const fields = asJson(body.fields);
    const linked = asList(fields.issuelinks).flatMap((link) => [asJson(link.outwardIssue), asJson(link.inwardIssue)]);
    return [...asList(fields.subtasks), ...linked]
      .map((issue) => ({ key: asText(issue.key), summary: asText(asJson(issue.fields).summary) }))
      .filter((issue) => issue.key !== "");
  }

  async linkTo(parentKey: string, key: string): Promise<void> {
    ensure(await call(route`/rest/api/3/issueLink`, "POST", {
      type: { name: "Relates" }, inwardIssue: { key: parentKey }, outwardIssue: { key },
    }), "link the task to its parent");
  }

  async states(keys: string[]): Promise<{ done: string[]; missing: string[] }> {
    const done: string[] = [];
    const missing: string[] = [];
    for (let start = 0; start < keys.length; start += 100) {
      const batch = keys.slice(start, start + 100);
      const body = ensure(await call(route`/rest/api/3/issue/bulkfetch`, "POST", { issueIdsOrKeys: batch, fields: ["status"] }), "read the sub-tasks");
      const found = new Set<string>();
      for (const issue of asList(body.issues)) {
        const key = asText(issue.key);
        found.add(key);
        if (asJson(asJson(asJson(issue.fields).status).statusCategory).key === "done") done.push(key);
      }
      for (const key of batch.filter((entry) => !found.has(entry))) {
        // A moved issue comes back under its new key, so ask for this one directly.
        const single = await call(route`/rest/api/3/issue/${key}?fields=status`);
        if (single.status === 404) missing.push(key);
        else if (asJson(asJson(asJson(single.body.fields).status).statusCategory).key === "done") done.push(key);
      }
    }
    return { done, missing };
  }

  async close(key: string): Promise<boolean> {
    const reply = await call(route`/rest/api/3/issue/${key}/transitions`);
    if (reply.status === 404) return true;
    const transition = asList(ensure(reply, "read the sub-task workflow").transitions)
      .find((entry) => asJson(asJson(entry.to).statusCategory).key === "done");
    if (!transition) return (await this.states([key])).done.includes(key);
    return (await call(route`/rest/api/3/issue/${key}/transitions`, "POST", { transition: { id: asText(transition.id) } })).status === 204;
  }

  async remove(key: string): Promise<void> {
    const reply = await call(route`/rest/api/3/issue/${key}?deleteSubtasks=true`, "DELETE");
    if (reply.status !== 404) ensure(reply, `delete ${key}`);
  }

  async findProjects(query: string): Promise<JiraTarget[]> {
    const search = new URLSearchParams({ maxResults: "12", action: "create", orderBy: "name", ...(query ? { query } : {}) });
    const body = ensure(await call(assumeTrustedRoute(`/rest/api/3/project/search?${search.toString()}`)), "list projects");
    const targets = await Promise.all(asList(body.values).map(projectTarget));
    return targets.filter((target): target is JiraTarget => target !== null);
  }

  async findPeople(query: string): Promise<Actor[]> {
    const body = ensure(await call(route`/rest/api/3/user/search?query=${query}&maxResults=20`), "search people");
    return asList(body.values).filter((user) => user.accountType === "atlassian").map(person);
  }
}
