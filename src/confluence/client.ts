import api, { assumeTrustedRoute, route } from "@forge/api";
import type { Route } from "@forge/api";
import type { ConfluenceTarget } from "../core/types";
import type { ConfluenceClient, PageRef } from "../services/deps";
import { UserError } from "../services/deps";

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const asJson = (value: unknown): Json => (isJson(value) ? value : {});
const asList = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isJson) : []);
const asText = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

async function call(path: Route, method = "GET", body?: unknown): Promise<{ status: number; body: Json }> {
  const response = await api.asUser().requestConfluence(path, {
    method,
    headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  try {
    return { status: response.status, body: text === "" ? {} : asJson(JSON.parse(text)) };
  } catch {
    return { status: response.status, body: { message: text.slice(0, 300) } };
  }
}

function ensure(reply: { status: number; body: Json }, doing: string): Json {
  if (reply.status >= 200 && reply.status < 300) return reply.body;
  const detail = asList(reply.body.errors).map((error) => asText(error.title) || asText(error.detail)).filter(Boolean).join(" ") || asText(reply.body.message);
  throw new UserError(`Confluence could not ${doing} (${reply.status}).${detail ? ` ${detail}` : ""}`);
}

function pageRef(body: Json): PageRef {
  const links = asJson(body._links);
  return { id: asText(body.id), url: `${asText(links.base)}${asText(links.webui)}` };
}

export class ForgeConfluence implements ConfluenceClient {
  async createPage(input: { spaceId: string; parentId: string | null; title: string; body: string }): Promise<PageRef> {
    const post = (title: string) => call(route`/wiki/api/v2/pages`, "POST", {
      spaceId: input.spaceId, status: "current", title, ...(input.parentId ? { parentId: input.parentId } : {}),
      body: { representation: "storage", value: input.body },
    });
    let reply = await post(input.title);
    // Titles are unique in a space, so a leftover page of the same name gets a time beside it.
    if (reply.status === 400 && /title/i.test(JSON.stringify(reply.body))) {
      reply = await post(`${input.title} (${new Date().toISOString().slice(0, 19).replace("T", " ")})`);
    }
    return pageRef(ensure(reply, "create the page"));
  }

  async updatePage(id: string, title: string, body: string): Promise<PageRef | null> {
    const current = await call(route`/wiki/api/v2/pages/${id}`);
    if (current.status === 404) return null;
    const version = Number(asJson(ensure(current, "read the page").version).number ?? 1);
    return pageRef(ensure(await call(route`/wiki/api/v2/pages/${id}`, "PUT", {
      id, status: "current", title, version: { number: version + 1 }, body: { representation: "storage", value: body },
    }), "update the page"));
  }

  async remove(id: string): Promise<void> {
    const reply = await call(route`/wiki/api/v2/pages/${id}`, "DELETE");
    if (reply.status !== 404) ensure(reply, "delete the page");
  }

  async findSpaces(query: string): Promise<ConfluenceTarget[]> {
    const body = ensure(await call(route`/wiki/api/v2/spaces?limit=250&status=current`), "list spaces");
    const wanted = query.trim().toLowerCase();
    return asList(body.results)
      .filter((space) => wanted === "" || `${asText(space.name)} ${asText(space.key)}`.toLowerCase().includes(wanted))
      .slice(0, 25)
      .map((space) => ({
        spaceId: asText(space.id), spaceKey: asText(space.key), spaceName: asText(space.name),
        parentPageId: asText(space.homepageId) || null, parentPageTitle: null,
      }));
  }

  async findPages(spaceId: string, query: string): Promise<{ id: string; title: string }[]> {
    const search = new URLSearchParams({ limit: "250", sort: "title" });
    const body = ensure(await call(assumeTrustedRoute(`/wiki/api/v2/spaces/${encodeURIComponent(spaceId)}/pages?${search.toString()}`)), "list pages");
    const wanted = query.trim().toLowerCase();
    return asList(body.results)
      .map((page) => ({ id: asText(page.id), title: asText(page.title) }))
      .filter((page) => page.title.toLowerCase().includes(wanted))
      .slice(0, 25);
  }
}
