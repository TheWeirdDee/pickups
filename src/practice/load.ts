import type { LineChange, MasterLine, Production, Proposal, SheetLayout } from "../core/types";
import type { Result } from "../shared/api";
import type { Deps } from "../services/deps";
import { applyEdit, buildPickups, lineChange, newLine } from "../core/changes";
import { checkFit } from "../core/fit";
import { COLLECTIONS } from "../store/store";
import {
  HIGHLIGHT, PARTLY_RECORDED, PRACTICE_BUDGET, PRACTICE_CHANGES, PRACTICE_LANGUAGES, PRACTICE_LINES, PRACTICE_NAME,
} from "./script";

function practiceLayout(): SheetLayout {
  const columns: SheetLayout["columns"] = [];
  const add = (header: string, width: number, role: SheetLayout["columns"][number]["role"]): void => {
    columns.push({ index: columns.length, header, width, role });
  };
  add("Line ID", 10, { kind: "line_id" });
  add("Scene", 8, { kind: "keep" });
  add("Speaker", 14, { kind: "speaker" });
  add("English master", 48, { kind: "master" });
  add("Max seconds", 12, { kind: "limit" });
  add("Direction", 22, { kind: "notes" });
  for (const { code, name } of PRACTICE_LANGUAGES) {
    add(name, 48, { kind: "language_text", code });
    add(`${name} recorded`, 12, { kind: "language_recorded", code });
  }
  return {
    sheetName: "Script", headerRow: 0, merges: [], rightToLeft: false, columns, addedLineId: false,
    headerRows: [{ height: null, cells: columns.map((column) => ({ column: column.index, text: column.header, style: null })) }],
  };
}

/** Loads the sample production: locked master, recordings marked, and one change set waiting for verdicts. */
export async function loadPractice(deps: Deps): Promise<Result<"loadPractice">> {
  const existing = (await deps.store.list("productions", {})).filter((production) => production.practice);
  const loaded = existing.find((production) => production.ready);
  if (loaded) return { productionId: loaded.id };
  // A load that stopped halfway leaves nothing outside the app, so it is cleared and started again.
  for (const partial of existing) {
    for (const name of COLLECTIONS) if (name !== "productions") await deps.store.removeProduction(name, partial.id);
    await deps.store.remove("productions", [partial.id]);
  }

  const id = deps.newId();
  const by = await deps.jira.me();
  const at = deps.now();
  const languages = PRACTICE_LANGUAGES.map(({ code, name, charactersPerSecond, rate }) => ({
    code, name, charactersPerSecond, rate: { ...rate }, team: null, lead: null, reviewers: [], routingSource: "by_hand" as const,
  }));
  const lines = PRACTICE_LINES.map((source, position) => newLine({
    id: `${id}-${position + 1}`, productionId: id, lineId: `HC-${String(position + 1).padStart(3, "0")}`, position,
    edit: { speaker: source.speaker, text: source.master, limit: source.limit, notes: source.notes },
    kept: { 1: source.scene }, pinned: true,
    languages: Object.fromEntries(PRACTICE_LANGUAGES.map(({ code }, index) =>
      [code, { text: source.translations[index] ?? "", recorded: index < 4 || position < PARTLY_RECORDED }])),
  }));

  const changes: LineChange[] = [];
  const changed = new Map<string, MasterLine>();
  for (const { index, after } of PRACTICE_CHANGES) {
    const before = lines[index];
    if (!before) continue;
    const { line } = applyEdit(before, { speaker: before.speaker, text: after, limit: before.limit, notes: before.notes });
    lines[index] = line;
    changed.set(line.id, line);
    changes.push(lineChange(String(changes.length + 1), before, line));
  }
  const changeSet = { id: `${id}-CS-1`, productionId: id, number: 1, createdAt: at, createdBy: by, source: "edit" as const, changes, sends: {} };
  const { items } = buildPickups({ changeSet, lines: changed, openItems: [], createdAt: at });
  const proposals = items.flatMap((item): Proposal[] => {
    const language = PRACTICE_LANGUAGES.findIndex((entry) => entry.code === item.code);
    const sample = PRACTICE_CHANGES.find((entry) => lines[entry.index]?.id === item.masterLineId)?.proposals[language];
    if (!sample) return [];
    const { estimate, fit } = sample.draft
      ? checkFit(sample.draft, item.limit, PRACTICE_LANGUAGES[language]?.charactersPerSecond ?? null)
      : { estimate: null, fit: "unknown" as const };
    return [{
      id: `${item.id}.sample`, productionId: id, changeSetId: changeSet.id, pickupItemId: item.id, lineId: item.lineId, code: item.code,
      source: "sample", verdict: sample.verdict, reason: sample.reason, draft: sample.draft, estimate, fit,
      outcome: "pending", reviewer: null, reviewerReason: null, createdAt: at,
    }];
  });

  const production: Production = {
    id, name: PRACTICE_NAME, practice: true, ready: false, createdAt: at, createdBy: by, lock: { by, at }, languages,
    layout: practiceLayout(), budget: PRACTICE_BUDGET, jira: null, confluence: null, productionPageId: null,
    nextChangeSet: 2, nextLine: lines.length + 1, highlightLineId: `${id}-${HIGHLIGHT + 1}`,
  };
  await deps.store.put("productions", [production]);
  await Promise.all([
    deps.store.put("master_lines", lines),
    deps.store.put("change_sets", [changeSet]),
    deps.store.put("pickup_items", items),
    deps.store.put("proposals", proposals),
  ]);
  await deps.store.put("productions", [{ ...production, ready: true }]);
  return { productionId: id };
}
