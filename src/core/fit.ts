import type { Decimal, Fit, MasterLine } from "./types";
import { fromScaled, toScaled } from "./decimal";
import { characterCount } from "./text";

const UNIT = 1_000_000n;

/**
 * Characters per second for a language: the producer's setting, or the 90th percentile
 * (nearest rank) of characters per limit second across its recorded lines.
 */
export function speakingRate(setting: Decimal | null, lines: readonly MasterLine[], code: string): Decimal | null {
  if (setting !== null) return toScaled(setting) > 0n ? setting : null;
  const rates: bigint[] = [];
  for (const line of lines) {
    const language = line.languages[code];
    if (!language?.recorded || language.text.trim() === "" || line.limit === null || line.removed) continue;
    const limit = toScaled(line.limit);
    if (limit > 0n) rates.push((BigInt(characterCount(language.text)) * UNIT * UNIT) / limit);
  }
  if (rates.length === 0) return null;
  rates.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const rank = Math.ceil(rates.length * 0.9) - 1;
  const rate = rates[rank];
  return rate === undefined || rate === 0n ? null : fromScaled(rate);
}

export interface FitResult {
  estimate: Decimal | null;
  fit: Fit;
}

export function checkFit(text: string, limit: Decimal | null, rate: Decimal | null): FitResult {
  if (rate === null) return { estimate: null, fit: "unknown" };
  const perSecond = toScaled(rate);
  if (perSecond <= 0n) return { estimate: null, fit: "unknown" };
  const characters = BigInt(characterCount(text)) * UNIT * UNIT;
  // One decimal place, rounded up, so the figure shown never contradicts the verdict.
  const tenth = UNIT / 10n;
  const exact = characters / perSecond;
  const estimate = fromScaled(((exact + tenth - 1n) / tenth) * tenth);
  if (limit === null) return { estimate, fit: "unknown" };
  // Compared without dividing, so a line exactly on the limit fits.
  return { estimate, fit: characters <= toScaled(limit) * perSecond ? "fits" : "too_long" };
}
