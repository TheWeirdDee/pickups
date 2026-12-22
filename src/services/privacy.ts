import type { Store, Stored } from "../store/store";

export interface ReportedAccount {
  accountId: string;
  updatedAt: string;
}

export interface AccountUpdate {
  accountId: string;
  status: "closed" | "updated";
}

export interface PrivacyDeps {
  store: Store;
  /** Tells Atlassian whose names are stored and returns the accounts that changed. */
  report(accounts: ReportedAccount[]): Promise<AccountUpdate[]>;
  /** The person's current display name, or null when Jira no longer has them. */
  currentName(accountId: string): Promise<string | null>;
}

interface Person {
  since: string;
  names: Set<string>;
}

interface Change {
  names: ReadonlySet<string>;
  /** Null erases the person. */
  next: string | null;
}

/** Collections that hold names. Edit log entries are read a page at a time because there is one per edit. */
const NAMED = ["productions", "change_sets", "pickup_items", "edit_log", "proposals", "master_lines"] as const;
const PAGE = 400;
const TRIES = 3;
const ERASED = { id: "removed", name: "Former user" };

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every account ID and name pair inside a document. */
function peopleIn(value: unknown, found: (id: string, name: string) => void): void {
  if (Array.isArray(value)) {
    for (const entry of value) peopleIn(entry, found);
    return;
  }
  if (!isFields(value)) return;
  if (typeof value.decidedBy === "string" && typeof value.decidedByName === "string") found(value.decidedBy, value.decidedByName);
  for (const [key, entry] of Object.entries(value)) {
    if (PERSON_KEYS.has(key)) {
      for (const person of Array.isArray(entry) ? entry : [entry]) {
        if (isFields(person) && typeof person.id === "string" && typeof person.name === "string") found(person.id, person.name);
      }
    } else peopleIn(entry, found);
  }
}

const PERSON_KEYS = new Set(["by", "createdBy", "lead", "reviewers"]);

function rewrite(value: unknown, changes: ReadonlyMap<string, Change>): unknown {
  const byName = (name: unknown): unknown => {
    if (typeof name !== "string") return name;
    for (const change of changes.values()) if (change.names.has(name)) return change.next ?? ERASED.name;
    return name;
  };
  const person = (entry: unknown): unknown => {
    const change = isFields(entry) && typeof entry.id === "string" ? changes.get(entry.id) : undefined;
    if (!change || !isFields(entry)) return entry;
    return change.next === null ? ERASED : { ...entry, name: change.next };
  };
  const walk = (current: unknown): unknown => {
    if (Array.isArray(current)) return current.map(walk);
    if (!isFields(current)) return current;
    const next: Fields = {};
    for (const [key, entry] of Object.entries(current)) {
      if (key === "lead" && isFields(entry) && typeof entry.id === "string" && changes.get(entry.id)?.next === null) next[key] = null;
      else if (PERSON_KEYS.has(key)) next[key] = Array.isArray(entry) ? entry.map(person) : person(entry);
      else if (key === "updatedBy" || key === "reviewer") next[key] = byName(entry);
      else next[key] = walk(entry);
    }
    const decided = typeof current.decidedBy === "string" ? changes.get(current.decidedBy) : undefined;
    if (decided) {
      next.decidedByName = decided.next ?? ERASED.name;
      if (decided.next === null) next.decidedBy = ERASED.id;
    }
    return next;
  };
  return walk(value);
}

async function eachDocument(
  store: Store, name: (typeof NAMED)[number], visit: (document: Stored<{ id: string }>) => Promise<void> | void,
): Promise<void> {
  for (let offset = 0; ; offset += PAGE) {
    const page = await store.list(name, { offset, limit: PAGE });
    for (const document of page) await visit(document);
    if (page.length < PAGE) return;
  }
}

async function apply(store: Store, name: (typeof NAMED)[number], id: string, changes: ReadonlyMap<string, Change>): Promise<void> {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const current = await store.get(name, id);
    if (!current) return;
    const next = { ...current, ...(rewrite(current, changes) as typeof current) };
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    if (await store.swap(name, next, current.rev)) return;
  }
  throw new Error(`Could not update names in ${name} ${id}`);
}

/** Reports whose names are stored, then erases closed accounts and refreshes changed ones. */
export async function refreshPeople(deps: PrivacyDeps): Promise<void> {
  const started = new Map((await deps.store.list("productions", {})).map((production) => [production.id, production.createdAt]));
  const people = new Map<string, Person>();
  for (const name of NAMED) {
    await eachDocument(deps.store, name, (document) => {
      const since = started.get("productionId" in document ? String(document.productionId) : document.id) ?? new Date(0).toISOString();
      peopleIn(document, (id, personName) => {
        const person = people.get(id) ?? { since, names: new Set<string>() };
        person.names.add(personName);
        if (since < person.since) person.since = since;
        people.set(id, person);
      });
    });
  }
  people.delete(ERASED.id);
  if (people.size === 0) return;

  const updates = await deps.report([...people].map(([accountId, person]) => ({ accountId, updatedAt: person.since })));
  const changes = new Map<string, Change>();
  for (const update of updates) {
    const person = people.get(update.accountId);
    if (!person) continue;
    changes.set(update.accountId, { names: person.names, next: update.status === "closed" ? null : await deps.currentName(update.accountId) });
  }
  if (changes.size === 0) return;
  for (const name of NAMED) {
    const ids: string[] = [];
    await eachDocument(deps.store, name, (document) => { ids.push(document.id); });
    for (const id of ids) await apply(deps.store, name, id, changes);
  }
}
