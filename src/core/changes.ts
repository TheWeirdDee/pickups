import type {
  Actor, ChangeSet, Decimal, LanguageConfig, LineChange, MasterLine, PickupItem, Proposal,
} from "./types";
import type { CostResult } from "./cost";
import { totalCost } from "./cost";
import { changedWords, collapseSpacing } from "./text";

export interface LineEdit {
  speaker: string;
  text: string;
  limit: Decimal | null;
  notes: string;
}

export type EditKind = "none" | "spacing" | "change";

export function classifyEdit(line: Pick<MasterLine, "speaker" | "text" | "limit">, edit: LineEdit): EditKind {
  const sameLimit = line.limit === edit.limit;
  if (line.text === edit.text && line.speaker === edit.speaker && sameLimit) return "none";
  const sameText = collapseSpacing(line.text) === collapseSpacing(edit.text);
  const sameSpeaker = collapseSpacing(line.speaker) === collapseSpacing(edit.speaker);
  return sameText && sameSpeaker && sameLimit ? "spacing" : "change";
}

/** Applies an edit. Only a real change raises the version. */
export function applyEdit(line: MasterLine, edit: LineEdit): { line: MasterLine; kind: EditKind } {
  const kind = classifyEdit(line, edit);
  const next: MasterLine = { ...line, ...edit };
  if (kind === "change") {
    next.version = line.version + 1;
    next.history = [...line.history, { version: next.version, speaker: edit.speaker, text: edit.text, limit: edit.limit }];
  }
  return { line: next, kind };
}

export function recordedCodes(line: MasterLine): string[] {
  return Object.values(line.languages).filter((language) => language.recorded).map((language) => language.code);
}

export function lineChange(id: string, before: MasterLine, after: MasterLine): LineChange {
  return {
    id,
    kind: "edited",
    masterLineId: before.id,
    lineId: after.lineId,
    speakerBefore: before.speaker,
    speakerAfter: after.speaker,
    before: before.text,
    after: after.text,
    limitBefore: before.limit,
    limitAfter: after.limit,
    notes: after.notes,
    fromVersion: before.version,
    toVersion: after.version,
    recordedIn: recordedCodes(before).length,
  };
}

/** The master exactly as a language recorded it, when it has a recording. */
export function recordedSnapshot(line: MasterLine, code: string) {
  const language = line.languages[code];
  if (!language?.recorded || language.pinnedVersion === null) return null;
  return line.history.find((entry) => entry.version === language.pinnedVersion) ?? null;
}

export interface BuiltPickups {
  items: PickupItem[];
  carried: PickupItem[];
  proposals: Proposal[];
}

/**
 * One pickup item per language line that has text. Unsent items from earlier change sets
 * on the same line are carried into this one, so each language line is decided once.
 */
export function buildPickups(input: {
  changeSet: Pick<ChangeSet, "id" | "productionId" | "changes">;
  lines: ReadonlyMap<string, MasterLine>;
  openItems: readonly PickupItem[];
  createdAt: string;
}): BuiltPickups {
  const built: BuiltPickups = { items: [], carried: [], proposals: [] };
  for (const change of input.changeSet.changes) {
    if (change.kind !== "edited") continue;
    const line = input.lines.get(change.masterLineId);
    if (!line) continue;
    for (const language of Object.values(line.languages)) {
      if (language.text.trim() === "") continue;
      const recorded = recordedSnapshot(line, language.code);
      const id = `${input.changeSet.id}.${change.masterLineId}.${language.code}`;
      const item: PickupItem = {
        id,
        productionId: input.changeSet.productionId,
        changeSetId: input.changeSet.id,
        masterLineId: line.id,
        lineId: line.lineId,
        code: language.code,
        status: "needs_verdict",
        wasRecorded: language.recorded,
        speaker: line.speaker,
        before: recorded?.text ?? change.before,
        after: change.after,
        limit: change.limitAfter,
        notes: change.notes,
        fromVersion: change.fromVersion,
        toVersion: change.toVersion,
        verdict: null,
        approvedText: null,
        decidedBy: null,
        decidedByName: null,
        decidedAt: null,
        overruleReason: null,
        jiraIssueKey: null,
        jiraMissing: false,
        carriedInto: null,
      };
      built.items.push(item);
      for (const earlier of input.openItems) {
        if (earlier.masterLineId !== line.id || earlier.code !== language.code || earlier.carriedInto) continue;
        if (earlier.status === "needs_verdict" || earlier.status === "approved") {
          built.carried.push({ ...earlier, carriedInto: input.changeSet.id });
        }
      }
      const returnsToRecording =
        recorded !== null && recorded.text === line.text && recorded.speaker === line.speaker && recorded.limit === line.limit;
      if (returnsToRecording) {
        built.proposals.push({
          id: `${id}.rule`,
          productionId: item.productionId,
          changeSetId: item.changeSetId,
          pickupItemId: id,
          lineId: line.lineId,
          code: language.code,
          source: "rule",
          verdict: "no_change",
          reason: "The line is back to the exact text this language was recorded from.",
          draft: null,
          estimate: null,
          fit: "unknown",
          outcome: "pending",
          reviewer: null,
          reviewerReason: null,
          createdAt: input.createdAt,
        });
      }
    }
  }
  return built;
}

export interface Impact {
  lines: number;
  recorded: string[];
  unrecorded: string[];
  totalLanguages: number;
  cost: CostResult;
  hasRates: boolean;
}

/** What saving these edits would touch and cost. Runs as the producer types. */
export function impactOf(
  edits: readonly { before: MasterLine; after: LineEdit }[],
  languages: readonly LanguageConfig[],
): Impact {
  const entries = new Map<string, { code: string; lines: number; words: number }>();
  const touched = new Set<string>();
  let lines = 0;
  for (const { before, after } of edits) {
    if (classifyEdit(before, after) !== "change") continue;
    lines += 1;
    for (const language of languages) {
      const current = before.languages[language.code];
      if (!current || current.text.trim() === "") continue;
      touched.add(language.code);
      if (!current.recorded) continue;
      const from = recordedSnapshot(before, language.code)?.text ?? before.text;
      const entry = entries.get(language.code) ?? { code: language.code, lines: 0, words: 0 };
      entry.lines += 1;
      entry.words += changedWords(from, after.text);
      entries.set(language.code, entry);
    }
  }
  return {
    lines,
    recorded: languages.filter((language) => entries.has(language.code)).map((language) => language.code),
    unrecorded: lines === 0 ? [] : languages.filter((language) => !entries.has(language.code)).map((language) => language.code),
    totalLanguages: languages.length,
    cost: totalCost([...entries.values()], languages),
    hasRates: languages.some((language) => language.rate !== null),
  };
}

export function newLine(input: {
  id: string; productionId: string; lineId: string; position: number; edit: LineEdit;
  kept: Record<string, string>; languages: Record<string, { text: string; recorded: boolean }>;
  pinned: boolean; by?: Actor; at?: string;
}): MasterLine {
  const languages: MasterLine["languages"] = {};
  for (const [code, value] of Object.entries(input.languages)) {
    const hasText = value.text.trim() !== "";
    const pinned = hasText && (input.pinned || value.recorded);
    languages[code] = {
      masterLineId: input.id, code, text: value.text, recorded: value.recorded && hasText, pinnedVersion: pinned ? 1 : null,
    };
  }
  return {
    id: input.id, productionId: input.productionId, lineId: input.lineId, position: input.position,
    ...input.edit, version: 1, removed: false, kept: input.kept,
    history: [{ version: 1, speaker: input.edit.speaker, text: input.edit.text, limit: input.edit.limit }],
    languages,
  };
}
