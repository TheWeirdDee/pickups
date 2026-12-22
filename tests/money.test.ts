import { describe, expect, it } from "vitest";
import { fromScaled, parseSeconds, toMoney, toScaled } from "../src/core/decimal";
import { addTotals, subtractTotals, totalCost } from "../src/core/cost";
import { checkFit, speakingRate } from "../src/core/fit";
import { changedWords, wordDiff } from "../src/core/text";
import { language, line } from "./helpers";

describe("decimals", () => {
  it("adds without float drift", () => {
    expect(fromScaled(toScaled("0.1") + toScaled("0.2"))).toBe("0.3");
    expect(toMoney(toScaled("1.005"))).toBe("1.01");
  });
  it("reads seconds the way spreadsheets write them", () => {
    expect(["3.5", "3,5", "3.5 s", "0:03.5", "1:02"].map(parseSeconds)).toEqual(["3.5", "3.5", "3.5", "3.5", "62"]);
    expect(["", "soon", "0", "-2"].map(parseSeconds)).toEqual([null, null, null, null]);
  });
});

describe("cost", () => {
  const fr = language("fr", { currency: "EUR", perLine: "12.50", sessionMinimum: "80", perWord: "0.12" });
  const de = language("de", { currency: "EUR", perLine: "14", sessionMinimum: "90", perWord: "0.14" });
  const ja = language("ja", { currency: "JPY", perLine: "2000", sessionMinimum: "15000", perWord: "20" });
  const es = language("es");

  it("uses the session minimum until the line fees pass it", () => {
    expect(totalCost([{ code: "fr", lines: 1, words: 2 }], [fr]).totals).toEqual([{ currency: "EUR", amount: "80.24" }]);
    expect(totalCost([{ code: "fr", lines: 7, words: 0 }], [fr]).totals).toEqual([{ currency: "EUR", amount: "87.50" }]);
  });

  it("keeps currencies apart and names languages without a rate", () => {
    const result = totalCost(["fr", "de", "ja", "es"].map((code) => ({ code, lines: 1, words: 1 })), [fr, de, ja, es]);
    expect(result.totals).toEqual([{ currency: "EUR", amount: "170.26" }, { currency: "JPY", amount: "15020.00" }]);
    expect(result.withoutRate).toEqual(["es"]);
    expect(addTotals([result.totals, result.totals])[0]?.amount).toBe("340.52");
    expect(subtractTotals(result.totals, result.totals).map((total) => total.amount)).toEqual(["0.00", "0.00"]);
  });
});

describe("words", () => {
  it("counts a replaced word once", () => {
    expect(changedWords("Close the door", "Close the gate")).toBe(1);
    expect(changedWords("Close the door", "Close the big heavy door")).toBe(2);
    expect(changedWords("Close the big door", "Close door")).toBe(2);
  });
  it("marks the changed words on both sides", () => {
    const diff = wordDiff("Wait 10 minutes", "Wait 15 minutes");
    expect(diff.after.filter((part) => part.changed).map((part) => part.text)).toEqual(["15"]);
    expect(diff.after.map((part) => part.text).join("")).toBe("Wait 15 minutes");
  });
});

describe("fit", () => {
  it("estimates from characters per second", () => {
    expect(checkFit("a".repeat(30), "2", "15")).toEqual({ estimate: "2", fit: "fits" });
    expect(checkFit("a".repeat(31), "2", "15")).toEqual({ estimate: "2.1", fit: "too_long" });
    expect(checkFit("abc", "2", null).fit).toBe("unknown");
    expect(checkFit("a".repeat(50), "1", "50.000001").fit).toBe("fits");
  });
  it("falls back to the 90th percentile of recorded lines", () => {
    const lines = Array.from({ length: 10 }, (_, i) =>
      line(`L-${i + 1}`, "x", { limit: "1", languages: { fr: { text: "a".repeat(i + 1), recorded: true } } }));
    expect(speakingRate(null, lines, "fr")).toBe("9");
    expect(speakingRate("14", lines, "fr")).toBe("14");
    expect(speakingRate(null, lines, "de")).toBeNull();
  });
});
