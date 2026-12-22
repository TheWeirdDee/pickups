import type { CurrencyTotal } from "../../../../src/core/cost";
import type { LanguageConfig } from "../../../../src/core/types";

export function money(total: CurrencyTotal): string {
  const [whole = "0", cents = "00"] = total.amount.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${total.amount.startsWith("-") ? "-" : ""}${total.currency} ${grouped}.${cents.padEnd(2, "0")}`;
}

export function moneyList(totals: readonly CurrencyTotal[]): string {
  return totals.length === 0 ? "0" : totals.map(money).join(" + ");
}

export function date(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function names(codes: readonly string[], languages: readonly LanguageConfig[]): string {
  return codes.map((code) => languages.find((language) => language.code === code)?.name ?? code).join(", ");
}

export function download(fileName: string, data: Uint8Array<ArrayBuffer>): void {
  const url = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function fileName(...parts: string[]): string {
  return `${parts.join(" - ").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim()}.xlsx`;
}
