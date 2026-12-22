import type { ChangeSet, LanguageConfig, MasterLine, PickupItem } from "./types";
import type { CurrencyTotal } from "./cost";
import { addTotals, itemsCost } from "./cost";
import { isBehind, isOpen } from "./pinning";
import { toScaled } from "./decimal";

export type SyncCell =
  | { state: "not_affected" }
  | { state: "awaiting"; count: number }
  | { state: "with_studio"; count: number }
  | { state: "in_step" };

export interface SyncRow {
  code: string;
  cells: SyncCell[];
  inStep: boolean;
  cost: CurrencyTotal | null;
}

export interface SyncMatrix {
  rows: SyncRow[];
  inStep: number;
  spent: CurrencyTotal[];
}

export function syncCell(items: readonly PickupItem[]): SyncCell {
  const live = items.filter((item) => item.carriedInto === null);
  if (live.length === 0) return { state: "not_affected" };
  const awaiting = live.filter((item) => item.status === "needs_verdict").length;
  if (awaiting > 0) return { state: "awaiting", count: awaiting };
  const studio = live.filter((item) => item.status !== "in_step").length;
  return studio > 0 ? { state: "with_studio", count: studio } : { state: "in_step" };
}

/** In step means no open pickup and no recorded line behind the master. */
export function languageInStep(code: string, lines: readonly MasterLine[], items: readonly PickupItem[]): boolean {
  if (items.some((item) => item.code === code && isOpen(item))) return false;
  return !lines.some((line) => {
    const language = line.languages[code];
    return !line.removed && language !== undefined && isBehind(line, language);
  });
}

export function syncMatrix(
  languages: readonly LanguageConfig[],
  changeSets: readonly ChangeSet[],
  lines: readonly MasterLine[],
  items: readonly PickupItem[],
): SyncMatrix {
  const rows = languages.map((language): SyncRow => {
    const own = items.filter((item) => item.code === language.code);
    const costs = changeSets.map((set) =>
      itemsCost(own.filter((item) => item.changeSetId === set.id), [language], "confirmed").totals);
    return {
      code: language.code,
      cells: changeSets.map((set) => syncCell(own.filter((item) => item.changeSetId === set.id))),
      inStep: languageInStep(language.code, lines, own),
      cost: addTotals(costs)[0] ?? null,
    };
  });
  return {
    rows,
    inStep: rows.filter((row) => row.inStep).length,
    spent: addTotals(rows.map((row) => (row.cost ? [row.cost] : []))),
  };
}

export function overBudget(spent: string, budget: string): bigint {
  const difference = toScaled(spent) - toScaled(budget);
  return difference > 0n ? difference : 0n;
}
