import type { Decimal, LanguageConfig, PickupItem, Rate } from "./types";
import { toMoney, toScaled } from "./decimal";
import { changedWords } from "./text";

export interface CostLine {
  code: string;
  lines: number;
  words: number;
}

export interface CurrencyTotal {
  currency: string;
  amount: Decimal;
}

export interface CostResult {
  totals: CurrencyTotal[];
  byLanguage: Record<string, CurrencyTotal>;
  withoutRate: string[];
}

/** The larger of the session minimum and lines times the line fee, plus words times the word fee. */
export function languageCost(rate: Rate, lines: number, words: number): bigint {
  if (lines === 0) return 0n;
  const perLine = toScaled(rate.perLine) * BigInt(lines);
  const minimum = toScaled(rate.sessionMinimum);
  return (perLine > minimum ? perLine : minimum) + toScaled(rate.perWord) * BigInt(words);
}

export function totalCost(entries: readonly CostLine[], languages: readonly LanguageConfig[]): CostResult {
  const totals = new Map<string, bigint>();
  const result: CostResult = { totals: [], byLanguage: {}, withoutRate: [] };
  for (const entry of entries) {
    if (entry.lines === 0) continue;
    const rate = languages.find((language) => language.code === entry.code)?.rate ?? null;
    if (!rate) {
      result.withoutRate.push(entry.code);
      continue;
    }
    const cost = languageCost(rate, entry.lines, entry.words);
    result.byLanguage[entry.code] = { currency: rate.currency, amount: toMoney(cost) };
    totals.set(rate.currency, (totals.get(rate.currency) ?? 0n) + cost);
  }
  result.totals = sortTotals(totals);
  return result;
}

function sortTotals(totals: Map<string, bigint>): CurrencyTotal[] {
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount: toMoney(amount) }));
}

/** Adds totals per currency. Currencies are never converted. */
export function addTotals(groups: readonly (readonly CurrencyTotal[])[]): CurrencyTotal[] {
  const totals = new Map<string, bigint>();
  for (const total of groups.flat()) {
    totals.set(total.currency, (totals.get(total.currency) ?? 0n) + toScaled(total.amount));
  }
  return sortTotals(totals);
}

export function subtractTotals(from: readonly CurrencyTotal[], take: readonly CurrencyTotal[]): CurrencyTotal[] {
  const totals = new Map(from.map((total) => [total.currency, toScaled(total.amount)]));
  for (const total of take) totals.set(total.currency, (totals.get(total.currency) ?? 0n) - toScaled(total.amount));
  return sortTotals(totals);
}

export type CostScope = "everything" | "confirmed" | "still_possible";

function counts(item: PickupItem, scope: CostScope): boolean {
  if (!item.wasRecorded || item.carriedInto !== null) return false;
  if (scope === "everything") return true;
  if (scope === "confirmed") return item.verdict === "re_record" && item.status !== "needs_verdict";
  return item.verdict !== "no_change";
}

/** Cost of one change set's pickup items. */
export function itemsCost(items: readonly PickupItem[], languages: readonly LanguageConfig[], scope: CostScope): CostResult {
  const byCode = new Map<string, CostLine>();
  for (const item of items) {
    if (!counts(item, scope)) continue;
    const entry = byCode.get(item.code) ?? { code: item.code, lines: 0, words: 0 };
    entry.lines += 1;
    entry.words += changedWords(item.before, item.after);
    byCode.set(item.code, entry);
  }
  return totalCost([...byCode.values()], languages);
}

export interface ChangeSetCost {
  everything: CostResult;
  confirmed: CostResult;
  saved: CurrencyTotal[];
}

export function changeSetCost(items: readonly PickupItem[], languages: readonly LanguageConfig[]): ChangeSetCost {
  const everything = itemsCost(items, languages, "everything");
  const possible = itemsCost(items, languages, "still_possible");
  return {
    everything,
    confirmed: itemsCost(items, languages, "confirmed"),
    saved: subtractTotals(everything.totals, possible.totals),
  };
}
