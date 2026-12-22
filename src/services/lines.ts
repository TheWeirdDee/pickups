import type { LineChange, MasterLine, Production } from "../core/types";
import type { ImportPlan, Payload, Result } from "../shared/api";
import type { Deps } from "./deps";
import type { Stored } from "../store/store";
import { applyEdit, lineChange, newLine, recordedCodes } from "../core/changes";
import { isOpen, withLanguage } from "../core/pinning";
import { lineIdMaker } from "../core/matching";
import { isDecimal } from "../core/decimal";
import { UserError, allLines, changeLine, getProduction, languageOf } from "./deps";
import { commitMaster, refuseWhileSaving, withMaster } from "./commit";

export async function getLines(deps: Deps, input: Payload<"getLines">): Promise<Result<"getLines">> {
  const { productionId, offset, limit } = input;
  const [lines, total, items] = await Promise.all([
    deps.store.list("master_lines", { productionId, offset, limit }),
    deps.store.count("master_lines", productionId),
    offset === 0 ? deps.store.list("pickup_items", { productionId }) : Promise.resolve([]),
  ]);
  return {
    lines, total,
    openPickups: items.filter(isOpen).map(({ masterLineId, code, changeSetId }) => ({ masterLineId, code, changeSetId })),
  };
}

function checkLimit(limit: string | null): void {
  if (limit !== null && !isDecimal(limit)) throw new UserError("Duration limit must be a number of seconds, such as 3.5.");
}

/** Edits the master in place. Allowed only while the master is unlocked. */
export async function saveMasterCell(deps: Deps, input: Payload<"saveMasterCell">): Promise<Result<"saveMasterCell">> {
  checkLimit(input.edit.limit);
  const production = await getProduction(deps, input.productionId);
  if (production.lock) throw new UserError("The master is locked. Open the line to change it.");
  refuseWhileSaving(deps, production);
  const line = await ownLine(deps, input.productionId, input.masterLineId);
  const snapshot = { version: line.version, speaker: input.edit.speaker, text: input.edit.text, limit: input.edit.limit };
  const next: MasterLine = { ...line, ...input.edit, history: [...line.history.slice(0, -1), snapshot] };
  return saveOrConflict(deps, next, input.rev);
}

async function ownLine(deps: Deps, productionId: string, id: string): Promise<Stored<MasterLine>> {
  const line = await deps.store.get("master_lines", id);
  if (!line || line.productionId !== productionId) throw new UserError("This line no longer exists.");
  return line;
}

async function saveOrConflict(deps: Deps, line: MasterLine, rev: number): Promise<Result<"saveMasterCell">> {
  if (await deps.store.swap("master_lines", line, rev)) return { ok: true };
  const conflict = await deps.store.get("master_lines", line.id);
  if (!conflict) throw new UserError("This line no longer exists.");
  return { ok: false, conflict };
}

export async function saveLanguageText(deps: Deps, input: Payload<"saveLanguageText">): Promise<Result<"saveLanguageText">> {
  const production = await getProduction(deps, input.productionId);
  languageOf(production, input.code);
  const line = await ownLine(deps, input.productionId, input.masterLineId);
  const current = line.languages[input.code];
  if ((current?.text ?? "") !== input.before) return { ok: false, conflict: line };
  const by = await deps.jira.me();
  const at = deps.now();
  const hasText = input.text.trim() !== "";
  const next = withLanguage(line, input.code, {
    text: input.text,
    recorded: hasText && (current?.recorded ?? false),
    // Text added after the lock is pinned when it is saved.
    pinnedVersion: hasText ? (current?.pinnedVersion ?? (production.lock ? line.version : null)) : null,
    updatedBy: by.name, updatedAt: at,
  });
  const saved = await saveOrConflict(deps, next, line.rev);
  if (saved.ok) {
    await deps.store.put("edit_log", [{
      id: deps.newId(), productionId: production.id, masterLineId: line.id, code: input.code, field: "text", value: input.text, by, at,
    }]);
  }
  return saved;
}

export async function setRecorded(deps: Deps, input: Payload<"setRecorded">): Promise<Result<"setRecorded">> {
  const production = await getProduction(deps, input.productionId);
  languageOf(production, input.code);
  await ownLine(deps, input.productionId, input.masterLineId);
  const items = await deps.store.list("pickup_items", { productionId: production.id });
  if (items.some((item) => item.masterLineId === input.masterLineId && item.code === input.code && isOpen(item))) {
    throw new UserError("This line has an open pickup. Finish it on the language page.");
  }
  const by = await deps.jira.me();
  const at = deps.now();
  await changeLine(deps, input.masterLineId, (line) => {
    const current = line.languages[input.code];
    if (!current || current.text.trim() === "") throw new UserError("Add the translation before marking it recorded.");
    return withLanguage(line, input.code, {
      recorded: input.recorded,
      pinnedVersion: input.recorded ? line.version : current.pinnedVersion,
      updatedBy: by.name, updatedAt: at,
    });
  });
  await deps.store.put("edit_log", [{
    id: deps.newId(), productionId: production.id, masterLineId: input.masterLineId, code: input.code,
    field: "recorded", value: String(input.recorded), by, at,
  }]);
  return { ok: true };
}

export async function saveEdits(deps: Deps, input: Payload<"saveEdits">): Promise<Result<"saveEdits">> {
  if (input.edits.length === 0) throw new UserError("Nothing has changed.");
  const saved = await withMaster(deps, input.productionId, async (production, token): Promise<Result<"saveEdits"> | null> => {
    if (!production.lock) throw new UserError("Lock the master before creating pickups.");
    const before = new Map<string, MasterLine>();
    const updated: MasterLine[] = [];
    const changes: LineChange[] = [];
    for (const edit of input.edits) {
      checkLimit(edit.limit);
      const line = await ownLine(deps, production.id, edit.masterLineId);
      if (line.rev !== edit.rev) return { ok: false, conflict: line };
      const next = applyEdit(line, { speaker: edit.speaker, text: edit.text, limit: edit.limit, notes: edit.notes });
      before.set(line.id, line);
      updated.push(next.line);
      if (next.kind === "change") changes.push(lineChange(`${changes.length + 1}`, line, next.line));
    }
    const changeSetId = await commitMaster(deps, production, token, { before, updated, added: [], changes, source: "edit" });
    return changeSetId ? { ok: true, changeSetId } : null;
  });
  if (saved && !saved.ok) return saved;
  await deps.store.remove("drafts", [`${input.productionId}.${deps.accountId}`]);
  if (!saved) throw new UserError("Only spacing or notes changed. Recorded lines stay in step.");
  return saved;
}

export async function saveDraft(deps: Deps, input: Payload<"saveDraft">): Promise<Result<"saveDraft">> {
  const id = `${input.productionId}.${deps.accountId}`;
  await getProduction(deps, input.productionId);
  if (input.edits.length === 0) await deps.store.remove("drafts", [id]);
  else await deps.store.put("drafts", [{ id, productionId: input.productionId, edits: input.edits }]);
  return { ok: true };
}

export async function stagePart(deps: Deps, input: Payload<"stagePart">): Promise<Result<"stagePart">> {
  await getProduction(deps, input.productionId);
  await deps.store.put("staged", [{
    id: `${input.productionId}.${input.stageId}.${input.part}`, productionId: input.productionId, part: input.part, body: input.body,
  }]);
  return { ok: true };
}

/** Commits a reviewed import: changed, new, removed and moved lines, as one change set when the master is locked. */
export async function saveImport(deps: Deps, input: Payload<"saveImport">): Promise<Result<"saveImport">> {
  return withMaster(deps, input.productionId, (production, token) => commitImport(deps, input, production, token));
}

async function commitImport(
  deps: Deps, input: Payload<"saveImport">, production: Production, token: string,
): Promise<Result<"saveImport">> {
  const stageIds = Array.from({ length: input.parts }, (_, part) => `${production.id}.${input.stageId}.${part}`);
  const parts = await Promise.all(stageIds.map((id) => deps.store.get("staged", id)));
  if (parts.some((part) => part === null)) throw new UserError("The import did not arrive in full. Try again.");
  const plan: ImportPlan = JSON.parse(parts.map((part) => part?.body ?? "").join(""));

  const lines = new Map<string, Stored<MasterLine>>((await allLines(deps, production.id)).map((line) => [line.id, line]));
  const touched = new Map<string, MasterLine>();
  const changes: LineChange[] = [];
  const nextId = (): string => String(changes.length + 1);

  for (const [id, position] of plan.positions) {
    const line = lines.get(id);
    if (line && line.position !== position) touched.set(id, { ...line, position });
  }
  for (const { masterLineId, edit, kept } of plan.changed) {
    checkLimit(edit.limit);
    const before = touched.get(masterLineId) ?? lines.get(masterLineId);
    if (!before) throw new UserError("A line in this import no longer exists. Import the file again.");
    if (production.lock) {
      const { line, kind } = applyEdit(before, edit);
      const after = { ...line, kept: { ...before.kept, ...kept } };
      touched.set(masterLineId, after);
      if (kind === "change") changes.push(lineChange(nextId(), before, after));
    } else {
      touched.set(masterLineId, {
        ...before, ...edit, kept: { ...before.kept, ...kept },
        history: [...before.history.slice(0, -1), { version: before.version, speaker: edit.speaker, text: edit.text, limit: edit.limit }],
      });
    }
  }
  for (const id of plan.removed) {
    const before = lines.get(id);
    if (!before) continue;
    touched.set(id, { ...before, removed: true });
    changes.push({ ...lineChange(nextId(), before, before), kind: "removed", after: "" });
  }
  const makeId = lineIdMaker([...lines.values()].map((line) => line.lineId));
  const added: MasterLine[] = [];
  const taken = new Set([...lines.values()].map((line) => line.lineId));
  for (const { row, position } of plan.added) {
    const lineId = row.lineId && !taken.has(row.lineId) ? row.lineId : makeId();
    taken.add(lineId);
    const line = newLine({
      id: `${production.id}-${production.nextLine + added.length}`, productionId: production.id, lineId, position,
      edit: { speaker: row.speaker, text: row.text, limit: row.limit, notes: row.notes },
      kept: row.kept, languages: row.languages, pinned: production.lock !== null,
    });
    added.push(line);
    changes.push({ ...lineChange(nextId(), line, line), kind: "added", before: "", recordedIn: recordedCodes(line).length });
  }

  for (const id of touched.keys()) {
    const line = lines.get(id);
    if (line && line.rev !== plan.revs?.[id]) {
      throw new UserError(`${line.lineId} changed after you opened this import. Import the file again to keep that edit.`);
    }
  }
  const changeSetId = await commitMaster(deps, production, token, {
    before: lines, updated: [...touched.values()], added, changes: production.lock ? changes : [], source: "import",
  });
  await deps.store.remove("staged", stageIds);
  return { changeSetId };
}
