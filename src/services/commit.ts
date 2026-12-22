import type { ChangeSet, LineChange, MasterLine, PickupItem, Production, Proposal } from "../core/types";
import type { Deps } from "./deps";
import type { Stored } from "../store/store";
import { buildPickups } from "../core/changes";
import { isOpen } from "../core/pinning";
import { UserError, changeItem, changeLine, changeProduction, getProduction } from "./deps";

/** Longer than any function may run, so an expired claim never belongs to a running save. */
export const CLAIM_MS = 120_000;
/** Marks a claim that can be taken over at once. */
export const EXPIRED = new Date(0).toISOString();
const JOURNAL_PART = 400_000;

type MasterState = Pick<MasterLine, "version" | "speaker" | "text" | "limit" | "notes" | "removed">;

interface Journal {
  changeSet: ChangeSet | null;
  items: PickupItem[];
  carried: string[];
  proposals: Proposal[];
  added: MasterLine[];
  updated: { base: MasterState; after: MasterLine }[];
}

export interface MasterPlan {
  /** Lines as they were read, by ID. */
  before: ReadonlyMap<string, MasterLine>;
  updated: readonly MasterLine[];
  added: readonly MasterLine[];
  changes: readonly LineChange[];
  source: "edit" | "import";
}

export function claimIsLive(deps: Deps, at: string): boolean {
  return Date.parse(deps.now()) - Date.parse(at) < CLAIM_MS;
}

const masterState = ({ version, speaker, text, limit, notes, removed }: MasterLine): MasterState =>
  ({ version, speaker, text, limit, notes, removed });
const sameState = (a: MasterState, b: MasterState): boolean =>
  a.version === b.version && a.speaker === b.speaker && a.text === b.text && a.limit === b.limit && a.notes === b.notes && a.removed === b.removed;

export function refuseWhileSaving(deps: Deps, production: Production): void {
  if (production.saving && claimIsLive(deps, production.saving.at)) {
    throw new UserError("Someone else is saving this script. Wait a moment and try again.");
  }
}

const journalId = (productionId: string, token: string, part: number): string => `${productionId}.save-${token}.${part}`;

async function release(deps: Deps, productionId: string, token: string): Promise<void> {
  await changeProduction(deps, productionId, (current) => (current.saving?.token === token ? { ...current, saving: null } : current));
}

/** Gives up a save that never completed its journal. */
async function abandon(deps: Deps, productionId: string, token: string): Promise<void> {
  await release(deps, productionId, token);
  const prefix = journalId(productionId, token, 0).slice(0, -1);
  const parts = (await deps.store.list("staged", { productionId })).filter((part) => part.id.startsWith(prefix));
  await deps.store.remove("staged", parts.map((part) => part.id));
}

/** Finishes a save that was interrupted after its journal was complete, and drops one that was not. */
export async function recoverSave(deps: Deps, productionId: string): Promise<void> {
  const production = await getProduction(deps, productionId);
  const { saving } = production;
  if (!saving || claimIsLive(deps, saving.at)) return;
  // Only one request takes the save over.
  if (!(await deps.store.swap("productions", { ...production, saving: { ...saving, at: deps.now() } }, production.rev))) return;
  if (saving.parts > 0) await applyJournal(deps, productionId, saving.token, saving.parts);
  else await abandon(deps, productionId, saving.token);
}

/** Runs one save of the master script at a time. Everything it reads stays current until it is saved. */
export async function withMaster<T>(deps: Deps, productionId: string, work: (production: Stored<Production>, token: string) => Promise<T>): Promise<T> {
  await recoverSave(deps, productionId);
  const token = deps.newId();
  await changeProduction(deps, productionId, (current) => {
    if (current.saving) refuseWhileSaving(deps, current);
    return { ...current, saving: { token, at: deps.now(), parts: 0 } };
  });
  try {
    return await work(await getProduction(deps, productionId), token);
  } finally {
    const current = await deps.store.get("productions", productionId);
    // A finished journal stays claimed until it has been applied.
    if (current?.saving?.token === token && current.saving.parts === 0) await abandon(deps, productionId, token);
  }
}

/** Saves lines, their change set and its pickups together. Returns the change set ID, if one was needed. */
export async function commitMaster(deps: Deps, production: Production, token: string, plan: MasterPlan): Promise<string | null> {
  const journal: Journal = {
    changeSet: null, items: [], carried: [], proposals: [], added: [...plan.added],
    updated: plan.updated.map((after) => ({ base: masterState(plan.before.get(after.id) ?? after), after })),
  };
  if (plan.changes.length > 0) {
    const number = production.nextChangeSet;
    const createdAt = deps.now();
    const changeSet: ChangeSet = {
      id: `${production.id}-CS-${number}`, productionId: production.id, number, createdAt,
      createdBy: await deps.jira.me(), source: plan.source, changes: [...plan.changes], sends: {},
    };
    const open = (await deps.store.list("pickup_items", { productionId: production.id })).filter(isOpen);
    const lines = new Map(plan.before);
    for (const line of [...plan.updated, ...plan.added]) lines.set(line.id, line);
    const built = buildPickups({ changeSet, lines, openItems: open, createdAt });
    // A line that left the script no longer needs its unsent pickups.
    const gone = new Set(plan.changes.filter((change) => change.kind === "removed").map((change) => change.masterLineId));
    const dropped = open.filter((item) => item.status !== "sent" && gone.has(item.masterLineId));
    journal.changeSet = changeSet;
    journal.items = built.items;
    journal.proposals = built.proposals;
    journal.carried = [...built.carried, ...dropped].map((item) => item.id);
  }
  const body = JSON.stringify(journal);
  const parts = Math.ceil(body.length / JOURNAL_PART);
  for (let part = 0; part < parts; part += 1) {
    await deps.store.put("staged", [{
      id: journalId(production.id, token, part), productionId: production.id, part, body: body.slice(part * JOURNAL_PART, (part + 1) * JOURNAL_PART),
    }]);
  }
  // From here the save always completes: now, or when the production is next opened.
  await changeProduction(deps, production.id, (current) => {
    if (current.saving?.token !== token) throw new UserError("This save took too long. Try again.");
    return {
      ...current, saving: { ...current.saving, parts },
      nextChangeSet: current.nextChangeSet + (journal.changeSet ? 1 : 0), nextLine: current.nextLine + plan.added.length,
    };
  });
  await applyJournal(deps, production.id, token, parts);
  return journal.changeSet?.id ?? null;
}

/** Every step can run twice without repeating or undoing anything. */
async function applyJournal(deps: Deps, productionId: string, token: string, parts: number): Promise<void> {
  const skipped: string[] = [];
  try {
    const ids = Array.from({ length: parts }, (_, part) => journalId(productionId, token, part));
    const stored = await Promise.all(ids.map((id) => deps.store.get("staged", id)));
    if (stored.some((part) => part === null)) throw new Error("save journal is incomplete");
    const journal: Journal = JSON.parse(stored.map((part) => part?.body ?? "").join(""));
    const { changeSet } = journal;

    const added: MasterLine[] = [];
    for (const line of journal.added) if (!(await deps.store.get("master_lines", line.id))) added.push(line);
    await deps.store.put("master_lines", added);
    await inGroups(journal.updated, async ({ base, after }) => {
      const { position, kept, history } = after;
      await changeLine(deps, after.id, (current) => {
        const state = masterState(current);
        if (!sameState(state, base) && !sameState(state, masterState(after))) {
          skipped.push(after.lineId);
          return current;
        }
        // Translations and recorded flags saved in the meantime stay as they are.
        return { ...current, ...masterState(after), position, kept, history };
      });
    });
    if (changeSet) {
      if (!(await deps.store.get("change_sets", changeSet.id))) await deps.store.put("change_sets", [changeSet]);
      const have = new Set((await deps.store.list("pickup_items", { productionId, parentId: changeSet.id })).map((item) => item.id));
      await deps.store.put("pickup_items", journal.items.filter((item) => !have.has(item.id)));
      const proposed = new Set((await deps.store.list("proposals", { productionId, parentId: changeSet.id })).map((entry) => entry.id));
      await deps.store.put("proposals", journal.proposals.filter((entry) => !proposed.has(entry.id)));
      await inGroups(journal.carried, async (id) => {
        await changeItem(deps, id, (item) =>
          (item.status === "needs_verdict" || item.status === "approved") && !item.carriedInto ? { ...item, carriedInto: changeSet.id } : item);
      });
    }
    await release(deps, productionId, token);
    await deps.store.remove("staged", ids);
  } catch (error) {
    console.error("save interrupted", error);
    await changeProduction(deps, productionId, (current) =>
      (current.saving?.token === token ? { ...current, saving: { ...current.saving, at: EXPIRED } } : current)).catch(() => undefined);
    throw new UserError("The save was interrupted. Reload the page to finish it.");
  }
  if (skipped.length > 0) throw new UserError(`${[...new Set(skipped)].join(", ")} changed while this was saving. The newer text was kept.`);
}

const GROUP = 8;

async function inGroups<T>(entries: readonly T[], work: (entry: T) => Promise<void>): Promise<void> {
  for (let start = 0; start < entries.length; start += GROUP) await Promise.all(entries.slice(start, start + GROUP).map(work));
}
