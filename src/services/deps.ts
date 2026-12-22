import type { Actor, ConfluenceTarget, JiraTarget, MasterLine, PickupItem, Production } from "../core/types";
import type { TeamsResult } from "../shared/api";
import type { Store, Stored } from "../store/store";

export interface IssueInput {
  projectId: string;
  typeId: string;
  parentKey: string | null;
  summary: string;
  description: object;
  labels: string[];
  assigneeId: string | null;
  teamId: string | null;
}

export interface IssueStates {
  done: string[];
  missing: string[];
}

export interface JiraClient {
  create(issue: IssueInput): Promise<string>;
  /** Creates up to 50 issues. A null marks one Jira refused. */
  createMany(issues: IssueInput[]): Promise<{ keys: (string | null)[]; error: string | null }>;
  childrenOf(parentKey: string): Promise<{ key: string; summary: string }[]>;
  linkTo(parentKey: string, key: string): Promise<void>;
  states(keys: string[]): Promise<IssueStates>;
  close(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  findProjects(query: string): Promise<JiraTarget[]>;
  findPeople(query: string): Promise<Actor[]>;
  me(): Promise<Actor>;
}

export interface PageRef {
  id: string;
  url: string;
}

export interface ConfluenceClient {
  createPage(input: { spaceId: string; parentId: string | null; title: string; body: string }): Promise<PageRef>;
  updatePage(id: string, title: string, body: string): Promise<PageRef | null>;
  remove(id: string): Promise<void>;
  findSpaces(query: string): Promise<ConfluenceTarget[]>;
  findPages(spaceId: string, query: string): Promise<{ id: string; title: string }[]>;
}

export interface GraphClient {
  teams(): Promise<TeamsResult>;
}

export interface Deps {
  store: Store;
  jira: JiraClient;
  confluence: ConfluenceClient;
  graph: GraphClient;
  accountId: string;
  now(): string;
  newId(): string;
}

/** A message written for the producer. Anything else is reported as an unexpected error. */
export class UserError extends Error {}

export async function getProduction(deps: Deps, id: string): Promise<Stored<Production>> {
  const production = await deps.store.get("productions", id);
  if (!production) throw new UserError("This production no longer exists.");
  return production;
}

const RETRIES = 6;

/** Reads, changes and saves one production, retrying when someone else saved first. */
export async function changeProduction(deps: Deps, id: string, change: (current: Production) => Production): Promise<Production> {
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    const current = await getProduction(deps, id);
    const next = change(current);
    if (await deps.store.swap("productions", next, current.rev)) return next;
  }
  throw new UserError("Someone else is saving this production. Try again.");
}

export async function changeLine(deps: Deps, id: string, change: (current: MasterLine) => MasterLine): Promise<MasterLine> {
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    const current = await deps.store.get("master_lines", id);
    if (!current) throw new UserError("This line no longer exists.");
    const next = change(current);
    if (await deps.store.swap("master_lines", next, current.rev)) return next;
  }
  throw new UserError("Someone else is saving this line. Try again.");
}

export async function changeItem(deps: Deps, id: string, change: (current: PickupItem) => PickupItem): Promise<PickupItem> {
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    const current = await deps.store.get("pickup_items", id);
    if (!current) throw new UserError("This pickup no longer exists.");
    const next = change(current);
    if (await deps.store.swap("pickup_items", next, current.rev)) return next;
  }
  throw new UserError("Someone else is saving this pickup. Try again.");
}

export async function allLines(deps: Deps, productionId: string): Promise<Stored<MasterLine>[]> {
  const lines: Stored<MasterLine>[] = [];
  for (;;) {
    const page = await deps.store.list("master_lines", { productionId, offset: lines.length, limit: 400 });
    lines.push(...page);
    if (page.length < 400) return lines;
  }
}

export function languageOf(production: Production, code: string) {
  const language = production.languages.find((entry) => entry.code === code);
  if (!language) throw new UserError("This production does not have that language.");
  return language;
}

export function changeSetName(number: number): string {
  return `CS-${number}`;
}
