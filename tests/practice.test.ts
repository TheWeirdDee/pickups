import { describe, expect, it } from "vitest";
import { checkFit } from "../src/core/fit";
import { PRACTICE_LANGUAGES, PRACTICE_LINES } from "../src/practice/script";

describe("practice script", () => {
  it("has every recorded translation inside its duration limit", () => {
    const over = PRACTICE_LINES.flatMap((line, index) =>
      line.translations.flatMap((text, language) => {
        const config = PRACTICE_LANGUAGES[language];
        const { fit, estimate } = checkFit(text, line.limit, config?.charactersPerSecond ?? null);
        return fit === "too_long" ? [`${index + 1} ${config?.code} ${estimate}/${line.limit}`] : [];
      }));
    expect(over).toEqual([]);
  });
});
