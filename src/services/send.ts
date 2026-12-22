import type { ChangeSet, LanguageSend, LedgerEntry, PickupItem, Production } from "../core/types";
import type { Payload, Result } from "../shared/api";
import type { Deps, IssueInput } from "./deps";
import { UserError, allLines, changeItem, changeProduction, getProduction, languageOf } from "./deps";
import { mayReview } from "./review";
import {
  escapeHtml, pageBody, pageTitle, parentDescription, parentSummary, subtaskDescription, subtaskSummary,
} from "./documents";
import { claimIsLive } from "./commit";

/** Sub-tasks per call, so one call stays well inside the function time limit. */
const SUBTASKS_PER_STEP = 20;

const EMPTY: LanguageSend = { parentKey: null, pageId: null, pageUrl: null, spreadsheetAttached: false, finishedAt: null };

async function changeSend(deps: Deps, changeSetId: string, code: string, change: Partial<LanguageSend> | ((send: LanguageSend) => Partial<LanguageSend>)): Promise<ChangeSet> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = await deps.store.get("change_sets", changeSetId);
    if (!current) throw new UserError("This change set no longer exists.");
    const send = { ...EMPTY, ...current.sends[code] };
    const next = { ...current, sends: { ...current.sends, [code]: { ...send, ...(typeof change === "function" ? change(send) : change) } } };
    if (await deps.store.swap("change_sets", next, current.rev)) return next;
  }
  throw new UserError("Someone else is saving this change set. Try again.");
}

async function remember(deps: Deps, productionId: string, kind: LedgerEntry["kind"], ids: string[]): Promise<void> {
  await deps.store.put("ledger", ids.map((externalId) => ({ id: `${productionId}.${kind}.${externalId}`, productionId, kind, externalId })));
}

function labels(production: Production, code: string): string[] {
  return ["pickups", `pickups-${code}`, ...(production.practice ? ["pickups-practice"] : [])];
}

export function issueFor(production: Production, item: PickupItem, parentKey: string): IssueInput {
  if (!production.jira) throw new UserError("Choose a Jira project first.");
  const language = languageOf(production, item.code);
  const { subtaskTypeId, parentTypeId, projectId } = production.jira;
  return {
    projectId, typeId: subtaskTypeId ?? parentTypeId, parentKey: subtaskTypeId ? parentKey : null,
    summary: subtaskSummary(item), description: subtaskDescription(item),
    labels: labels(production, item.code), assigneeId: language.lead?.id ?? null, teamId: null,
  };
}

async function parentFor(deps: Deps, production: Production, changeSet: ChangeSet, code: string, count: number): Promise<string> {
  const existing = changeSet.sends[code]?.parentKey;
  if (existing) return existing;
  if (!production.jira) throw new UserError("Choose a Jira project first.");
  const language = languageOf(production, code);
  const key = await deps.jira.create({
    projectId: production.jira.projectId, typeId: production.jira.parentTypeId, parentKey: null,
    summary: parentSummary(production, changeSet, language.name),
    description: parentDescription(production, language.name, count),
    labels: labels(production, code), assigneeId: language.lead?.id ?? null, teamId: language.team?.id ?? null,
  });
  await remember(deps, production.id, "jira_parent", [key]);
  await changeSend(deps, changeSet.id, code, { parentKey: key });
  return key;
}

async function productionPage(deps: Deps, production: Production): Promise<string | null> {
  if (!production.confluence) throw new UserError("Choose a Confluence space first.");
  if (production.productionPageId) return production.productionPageId;
  const page = await deps.confluence.createPage({
    spaceId: production.confluence.spaceId, parentId: production.confluence.parentPageId,
    title: `${production.name}: pickups`, body: `<p>Pickup scripts for ${escapeHtml(production.name)}, one page per language and change set.</p>`,
  });
  await remember(deps, production.id, "confluence_page", [page.id]);
  await changeProduction(deps, production.id, (current) => ({ ...current, productionPageId: page.id }));
  return page.id;
}

/**
 * One step of a send. The page calls it until `done`. Every created key is stored as soon as
 * it exists and existing sub-tasks are read back first, so a retry creates only what is missing.
 */
export async function sendStep(deps: Deps, input: Payload<"sendStep">): Promise<Result<"sendStep">> {
  return withSend(deps, input.changeSetId, input.code, () => sendNext(deps, input));
}

/** Lets one request at a time create Jira and Confluence items for a language. */
async function withSend<T>(deps: Deps, changeSetId: string, code: string, work: () => Promise<T>): Promise<T> {
  const token = deps.newId();
  await changeSend(deps, changeSetId, code, (send) => {
    if (send.claim && claimIsLive(deps, send.claim.at)) throw new UserError("This language is already being sent. Wait a moment and try again.");
    return { claim: { token, at: deps.now() } };
  });
  try {
    return await work();
  } finally {
    await changeSend(deps, changeSetId, code, (send) => (send.claim?.token === token ? { claim: null } : {}));
  }
}

async function sendNext(deps: Deps, input: Payload<"sendStep">): Promise<Result<"sendStep">> {
  const changeSet = await deps.store.get("change_sets", input.changeSetId);
  if (!changeSet) throw new UserError("This change set no longer exists.");
  const production = await getProduction(deps, changeSet.productionId);
  const { code } = input;
  if (!mayReview(production, code, deps.accountId)) throw new UserError("Only the listed reviewers can send this language.");
  if (!production.jira) throw new UserError("Choose a Jira project first.");
  if (!production.confluence) throw new UserError("Choose a Confluence space first.");

  const all = (await deps.store.list("pickup_items", { productionId: production.id, parentId: changeSet.id }))
    .filter((item) => item.code === code && !item.carriedInto);
  if (all.some((item) => item.status === "needs_verdict")) throw new UserError("Give every line a verdict before sending.");
  const pickups = all.filter((item) => item.verdict === "re_record" && item.wasRecorded);
  if (pickups.length === 0) throw new UserError("There is nothing to re-record in this language.");

  const parentKey = await parentFor(deps, production, changeSet, code, pickups.length);
  const progress = (created: number, error: string | null, done = false, send?: LanguageSend): Result<"sendStep"> =>
    ({ total: pickups.length, created, done, error, send: send ?? { ...EMPTY, ...changeSet.sends[code], parentKey } });

  let missing = pickups.filter((item) => item.jiraIssueKey === null);
  if (missing.length > 0) {
    if (missing.length < pickups.length || changeSet.sends[code]?.parentKey) {
      // An earlier attempt may have created sub-tasks whose keys were never saved.
      const known = new Set(pickups.map((item) => item.jiraIssueKey));
      const orphans = (await deps.jira.childrenOf(parentKey)).filter((child) => !known.has(child.key));
      for (const item of missing) {
        const index = orphans.findIndex((child) => child.summary === subtaskSummary(item));
        const orphan = index >= 0 ? orphans.splice(index, 1)[0] : undefined;
        if (orphan) await saveKey(deps, production, item, orphan.key);
        if (orphan) item.jiraIssueKey = orphan.key;
      }
      missing = missing.filter((item) => item.jiraIssueKey === null);
    }
    const batch = missing.slice(0, SUBTASKS_PER_STEP);
    if (batch.length > 0) {
      const { keys, error } = await deps.jira.createMany(batch.map((item) => issueFor(production, item, parentKey)));
      for (const [index, item] of batch.entries()) {
        const key = keys[index];
        if (!key) continue;
        const linked = production.jira.subtaskTypeId !== null;
        await saveKey(deps, production, item, key, linked);
        item.jiraIssueKey = key;
        item.jiraLinked = linked;
      }
      const created = pickups.filter((item) => item.jiraIssueKey !== null).length;
      if (created < pickups.length || error) return progress(created, error);
    }
  }

  await linkWaiting(deps, pickups, parentKey);
  const send = { ...EMPTY, ...changeSet.sends[code], parentKey };
  if (!send.pageId) {
    const lines = new Map((await allLines(deps, production.id)).map((line) => [line.id, line]));
    const page = await deps.confluence.createPage({
      spaceId: production.confluence.spaceId, parentId: await productionPage(deps, production),
      title: pageTitle(production, languageOf(production, code).name, changeSet),
      body: pageBody({ production, code, items: pickups, lines, parentKey }),
    });
    await remember(deps, production.id, "confluence_page", [page.id]);
    await changeSend(deps, changeSet.id, code, { pageId: page.id, pageUrl: page.url });
    return progress(pickups.length, null, true, { ...send, pageId: page.id, pageUrl: page.url });
  }
  return progress(pickups.length, null, true, send);
}

async function saveKey(deps: Deps, production: Production, item: PickupItem, key: string, linked = true): Promise<void> {
  await remember(deps, production.id, "jira_subtask", [key]);
  await changeItem(deps, item.id, (current) => ({
    ...current, jiraIssueKey: key, jiraMissing: false, jiraLinked: linked, status: current.status === "approved" ? "sent" : current.status,
  }));
}

/** Links tasks whose key was saved before their link was made. */
async function linkWaiting(deps: Deps, items: PickupItem[], parentKey: string): Promise<void> {
  for (const item of items) {
    if (item.jiraLinked !== false || !item.jiraIssueKey) continue;
    await deps.jira.linkTo(parentKey, item.jiraIssueKey);
    await changeItem(deps, item.id, (current) => ({ ...current, jiraLinked: true }));
    item.jiraLinked = true;
  }
}

export async function finishSend(deps: Deps, input: Payload<"finishSend">): Promise<Result<"finishSend">> {
  await changeSend(deps, input.changeSetId, input.code, { spreadsheetAttached: input.attached, finishedAt: deps.now() });
  return { ok: true };
}

export async function recreateSubtask(deps: Deps, itemId: string): Promise<Result<"recreateSubtask">> {
  const found = await deps.store.get("pickup_items", itemId);
  if (!found) throw new UserError("This pickup no longer exists.");
  return withSend(deps, found.changeSetId, found.code, () => recreateNow(deps, itemId));
}

async function recreateNow(deps: Deps, itemId: string): Promise<Result<"recreateSubtask">> {
  const item = await deps.store.get("pickup_items", itemId);
  if (!item || !item.jiraMissing) throw new UserError("This pickup already has its Jira item.");
  const production = await getProduction(deps, item.productionId);
  const changeSet = await deps.store.get("change_sets", item.changeSetId);
  let parentKey = changeSet?.sends[item.code]?.parentKey ?? null;
  if (!changeSet || !parentKey || !production.jira) throw new UserError("Send this language again from its change set.");
  if ((await deps.jira.states([parentKey])).missing.length > 0) {
    await changeSend(deps, changeSet.id, item.code, { parentKey: null });
    const sends = { ...changeSet.sends, [item.code]: { ...EMPTY, ...changeSet.sends[item.code], parentKey: null } };
    parentKey = await parentFor(deps, production, { ...changeSet, sends }, item.code, 1);
  }
  const key = await deps.jira.create(issueFor(production, item, parentKey));
  const linked = production.jira.subtaskTypeId !== null;
  await saveKey(deps, production, item, key, linked);
  await linkWaiting(deps, [{ ...item, jiraIssueKey: key, jiraLinked: linked }], parentKey);
  return { ok: true };
}
