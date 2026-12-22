import type { Decimal, MasterLine } from "./types";
import type { LineEdit } from "./changes";
import { classifyEdit } from "./changes";
import { normalize } from "./text";

export const MATCH_AT = 0.9;
export const UNCLEAR_AT = 0.6;

export interface ImportRow {
  /** Position in the incoming file, starting at zero. */
  row: number;
  lineId: string | null;
  speaker: string;
  text: string;
  limit: Decimal | null;
  notes: string;
  kept: Record<string, string>;
  languages: Record<string, { text: string; recorded: boolean }>;
}

export interface Candidate {
  masterLineId: string;
  similarity: number;
}

export type RowMatch =
  | { kind: "unchanged" | "changed" | "moved"; row: number; masterLineId: string; moved: boolean; similarity: number }
  | { kind: "new"; row: number }
  | { kind: "unclear"; row: number; candidates: Candidate[] };

export interface MatchResult {
  rows: RowMatch[];
  removed: string[];
}

export function editFrom(row: ImportRow): LineEdit {
  return { speaker: row.speaker, text: row.text, limit: row.limit, notes: row.notes };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = (previous[j - 1] ?? 0) + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1);
      current.push(Math.min(substitution, (previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** Edit-distance similarity of two normalized lines, from 0 to 1. */
export function similarity(a: string, b: string): number {
  const left = normalize(a);
  const right = normalize(b);
  const longest = Math.max(left.length, right.length);
  return longest === 0 ? 1 : 1 - levenshtein(left, right) / longest;
}

function bigrams(text: string): Set<string> {
  const grams = new Set<string>();
  for (let index = 0; index < text.length - 1; index += 1) grams.add(text.slice(index, index + 2));
  return grams;
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size + b.size === 0) return 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const gram of small) if (large.has(gram)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

const SHORTLIST = 8;

function shortlist(row: ImportRow, lines: { line: MasterLine; grams: Set<string>; length: number }[]): Candidate[] {
  const text = normalize(row.text);
  const grams = bigrams(text);
  return lines
    .filter(({ length }) => Math.min(length, text.length) >= UNCLEAR_AT * Math.max(length, text.length))
    .map((entry) => ({ line: entry.line, score: overlap(grams, entry.grams) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, SHORTLIST)
    .map(({ line }) => ({ masterLineId: line.id, similarity: similarity(row.text, line.text) }))
    .filter((candidate) => candidate.similarity >= UNCLEAR_AT)
    .sort((a, b) => b.similarity - a.similarity);
}

/** Positions that keep their relative order, found as a longest increasing run. */
function inOrder(positions: number[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = [];
  positions.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((positions[tails[middle] ?? 0] ?? 0) < value) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? (tails[low - 1] ?? -1) : -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  let cursor = tails[tails.length - 1] ?? -1;
  while (cursor >= 0) {
    kept.add(cursor);
    cursor = previous[cursor] ?? -1;
  }
  return kept;
}

function group<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const list = groups.get(name);
    if (list) list.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

export type Resolution = { row: number; action: "same"; masterLineId: string } | { row: number; action: "new" | "skip" };

/**
 * Matches incoming rows to the current master: by line ID, then by speaker and exact text,
 * then by similarity. Anything ambiguous is Unclear and waits for the producer.
 */
export function matchRows(
  current: readonly MasterLine[],
  incoming: readonly ImportRow[],
  resolutions: readonly Resolution[] = [],
): MatchResult {
  const lines = current.filter((line) => !line.removed).sort((a, b) => a.position - b.position);
  const byId = new Map(lines.map((line) => [line.id, line]));
  const free = new Set(lines.map((line) => line.id));
  const matched = new Map<number, Candidate>();
  const unclear = new Map<number, Candidate[]>();
  const settled = new Map(resolutions.map((resolution) => [resolution.row, resolution]));

  const take = (row: number, masterLineId: string, score: number): void => {
    matched.set(row, { masterLineId, similarity: score });
    free.delete(masterLineId);
  };

  for (const resolution of resolutions) {
    if (resolution.action === "same" && free.has(resolution.masterLineId)) {
      const row = incoming.find((entry) => entry.row === resolution.row);
      const line = byId.get(resolution.masterLineId);
      if (row && line) take(row.row, line.id, similarity(row.text, line.text));
    }
  }
  const waiting = (): ImportRow[] =>
    incoming.filter((row) => !matched.has(row.row) && !unclear.has(row.row) && !settled.has(row.row));

  const lineIds = new Map(lines.map((line) => [line.lineId.trim(), line]));
  for (const row of waiting()) {
    const line = row.lineId ? lineIds.get(row.lineId.trim()) : undefined;
    if (line && free.has(line.id)) take(row.row, line.id, similarity(row.text, line.text));
  }

  const key = (entry: { speaker: string; text: string }): string => `${normalize(entry.speaker)}\u0000${normalize(entry.text)}`;
  const freeByText = group(lines.filter((line) => free.has(line.id)), key);
  for (const [name, rows] of group(waiting(), key)) {
    const twins = freeByText.get(name);
    if (!twins) continue;
    if (twins.length === rows.length) {
      rows.forEach((row, index) => {
        const twin = twins[index];
        if (twin) take(row.row, twin.id, 1);
      });
    } else {
      // The same words appear a different number of times, so which one left is the producer's call.
      for (const row of rows) unclear.set(row.row, twins.map((twin) => ({ masterLineId: twin.id, similarity: 1 })));
    }
  }

  const pool = lines
    .filter((line) => free.has(line.id))
    .map((line) => ({ line, grams: bigrams(normalize(line.text)), length: normalize(line.text).length }));
  const scored = waiting().map((row) => ({ row, candidates: shortlist(row, pool) }));
  const strongRows = new Map<string, number>();
  for (const { candidates } of scored) {
    for (const candidate of candidates) {
      if (candidate.similarity >= MATCH_AT) {
        strongRows.set(candidate.masterLineId, (strongRows.get(candidate.masterLineId) ?? 0) + 1);
      }
    }
  }
  scored.sort((a, b) => (b.candidates[0]?.similarity ?? 0) - (a.candidates[0]?.similarity ?? 0));
  for (const { row, candidates } of scored) {
    const best = candidates[0];
    if (!best) continue;
    const strong = candidates.filter((candidate) => candidate.similarity >= MATCH_AT);
    const alone = strong.length === 1 && strongRows.get(best.masterLineId) === 1;
    if (alone && free.has(best.masterLineId)) take(row.row, best.masterLineId, best.similarity);
    else unclear.set(row.row, candidates.slice(0, 3));
  }

  const ordered = incoming.filter((row) => matched.has(row.row));
  const steady = inOrder(ordered.map((row) => byId.get(matched.get(row.row)?.masterLineId ?? "")?.position ?? 0));
  const moved = new Set(ordered.filter((_, index) => !steady.has(index)).map((row) => row.row));

  const rows: RowMatch[] = [];
  for (const row of incoming) {
    const match = matched.get(row.row);
    const line = match ? byId.get(match.masterLineId) : undefined;
    if (match && line) {
      const changed = classifyEdit(line, editFrom(row)) === "change";
      const isMoved = moved.has(row.row);
      rows.push({
        kind: changed ? "changed" : isMoved ? "moved" : "unchanged",
        row: row.row, masterLineId: line.id, moved: isMoved, similarity: match.similarity,
      });
      continue;
    }
    const resolution = settled.get(row.row);
    if (resolution?.action === "skip") continue;
    const candidates = resolution ? undefined : unclear.get(row.row)?.filter((candidate) => free.has(candidate.masterLineId));
    if (candidates && candidates.length > 0) rows.push({ kind: "unclear", row: row.row, candidates });
    else rows.push({ kind: "new", row: row.row });
  }

  const pending = rows.some((row) => row.kind === "unclear");
  const named = new Set(rows.flatMap((row) => (row.kind === "unclear" ? row.candidates.map((entry) => entry.masterLineId) : [])));
  const removed = lines.filter((line) => free.has(line.id) && !(pending && named.has(line.id))).map((line) => line.id);
  return { rows, removed };
}

/** Next free "L-001" style ID, continuing the highest number in use. */
export function lineIdMaker(taken: Iterable<string>): () => string {
  const used = new Set(taken);
  let next = 1;
  for (const id of used) {
    const number = /^L-(\d+)$/.exec(id)?.[1];
    if (number) next = Math.max(next, Number(number) + 1);
  }
  return () => {
    let id = `L-${String(next).padStart(3, "0")}`;
    while (used.has(id)) {
      next += 1;
      id = `L-${String(next).padStart(3, "0")}`;
    }
    used.add(id);
    next += 1;
    return id;
  };
}

/** Numbers repeated IDs as "12-2", "12-3" and fills blank ones. */
export function numberRepeats(ids: readonly (string | null)[]): string[] {
  const filled = ids.map((id) => id?.trim() ?? "");
  const make = lineIdMaker(filled.filter((id) => id !== ""));
  const used = new Set(filled.filter((id) => id !== ""));
  const seen = new Set<string>();
  return filled.map((id) => {
    if (id === "") return make();
    if (!seen.has(id)) {
      seen.add(id);
      return id;
    }
    let suffix = 2;
    while (used.has(`${id}-${suffix}`)) suffix += 1;
    const unique = `${id}-${suffix}`;
    used.add(unique);
    seen.add(unique);
    return unique;
  });
}

export function duplicateIds(ids: readonly (string | null)[]): number {
  const counts = group(ids.filter((id): id is string => Boolean(id?.trim())), (id) => id.trim());
  return [...counts.values()].filter((list) => list.length > 1).reduce((sum, list) => sum + list.length, 0);
}
