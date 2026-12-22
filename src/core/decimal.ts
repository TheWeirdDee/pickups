/** Exact decimal arithmetic on strings, scaled to six places. */
const PLACES = 6;
const SCALE = 10n ** BigInt(PLACES);

export const DECIMAL_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;

export function isDecimal(value: string): boolean {
  return DECIMAL_PATTERN.test(value.trim());
}

export function toScaled(value: string): bigint {
  const trimmed = value.trim();
  if (!isDecimal(trimmed)) throw new Error(`Not a decimal number: "${value}"`);
  const [whole = "0", fraction = ""] = trimmed.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(PLACES, "0"));
}

export function fromScaled(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const fraction = (absolute % SCALE).toString().padStart(PLACES, "0").replace(/0+$/, "");
  const whole = (absolute / SCALE).toString();
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** Money with exactly two places, rounded half up. */
export function toMoney(value: bigint): string {
  const negative = value < 0n;
  const cents = ((negative ? -value : value) + SCALE / 200n) / (SCALE / 100n);
  const text = `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
  return negative && cents > 0n ? `-${text}` : text;
}

/** Reads "3.5", "3,5", "0:03.5" or "3.5 s" from a spreadsheet cell. */
export function parseSeconds(raw: string): string | null {
  const text = raw.trim().replace(/\s*(s|sec|secs|seconds)\.?$/i, "").replace(",", ".");
  if (text === "") return null;
  const clock = /^(\d{1,3}):(\d{2}(?:\.\d+)?)$/.exec(text);
  if (clock) {
    const total = toScaled(clock[1] ?? "0") * 60n + toScaled((clock[2] ?? "0").slice(0, 9));
    return total > 0n ? fromScaled(total) : null;
  }
  if (!/^\d{1,6}(\.\d+)?$/.test(text)) return null;
  const [whole = "0", fraction = ""] = text.split(".");
  const scaled = toScaled(fraction ? `${whole}.${fraction.slice(0, PLACES)}` : whole);
  return scaled > 0n ? fromScaled(scaled) : null;
}
