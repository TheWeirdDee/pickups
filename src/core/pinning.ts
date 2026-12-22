import type { LanguageLine, MasterLine, PickupItem } from "./types";

export type CellState = "not_translated" | "translated" | "in_step" | "behind" | "pickup_open";

export function isBehind(line: Pick<MasterLine, "version">, language: LanguageLine): boolean {
  return language.recorded && (language.pinnedVersion ?? 0) < line.version;
}

export function isOpen(item: PickupItem): boolean {
  return item.status !== "in_step" && item.carriedInto === null;
}

export function cellState(line: MasterLine, language: LanguageLine | undefined, hasOpenPickup: boolean): CellState {
  if (!language || language.text.trim() === "") return "not_translated";
  if (hasOpenPickup) return "pickup_open";
  if (!language.recorded) return "translated";
  return isBehind(line, language) ? "behind" : "in_step";
}

/** Pins every language line that has text to the current master version. */
export function pinAll(line: MasterLine): MasterLine {
  const languages: MasterLine["languages"] = {};
  for (const [code, language] of Object.entries(line.languages)) {
    languages[code] =
      language.text.trim() !== "" && language.pinnedVersion === null
        ? { ...language, pinnedVersion: line.version }
        : language;
  }
  return { ...line, languages };
}

/**
 * Moves the pin as far as finished pickups allow. A later "No change needed here" never
 * jumps over an earlier re-record that the studio has not delivered.
 */
export function advancePin(current: number | null, items: readonly PickupItem[]): number | null {
  let pin = current;
  const ordered = items
    .filter((item) => item.carriedInto === null && item.toVersion > (current ?? 0))
    .sort((a, b) => a.toVersion - b.toVersion);
  for (const item of ordered) {
    if (item.status !== "in_step") break;
    pin = item.toVersion;
  }
  return pin;
}

export function withLanguage(line: MasterLine, code: string, change: Partial<LanguageLine>): MasterLine {
  const current: LanguageLine = line.languages[code] ?? {
    masterLineId: line.id, code, text: "", recorded: false, pinnedVersion: null,
  };
  return { ...line, languages: { ...line.languages, [code]: { ...current, ...change } } };
}
