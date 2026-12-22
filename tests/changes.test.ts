import { describe, expect, it } from "vitest";
import { applyEdit, buildPickups, classifyEdit, impactOf, lineChange } from "../src/core/changes";
import { advancePin, cellState, isBehind, pinAll, withLanguage } from "../src/core/pinning";
import type { ChangeSet, MasterLine, PickupItem } from "../src/core/types";
import { language, line } from "./helpers";

const base = line("L-001", "Keep the door closed.", {
  limit: "3",
  languages: {
    fr: { text: "Gardez la porte fermée.", recorded: true },
    de: { text: "Tür geschlossen halten.", recorded: false },
    ja: { text: "", recorded: false },
  },
});
const edit = (text: string, limit: string | null = "3") => ({ speaker: "Guide", text, limit, notes: "" });

function change(before: MasterLine, text: string, id = "cs1", open: PickupItem[] = []) {
  const after = applyEdit(before, edit(text)).line;
  const changeSet: Pick<ChangeSet, "id" | "productionId" | "changes"> = {
    id, productionId: "p", changes: [lineChange("c1", before, after)],
  };
  const built = buildPickups({ changeSet, lines: new Map([[after.id, after]]), openItems: open, createdAt: "2026-12-22T00:00:00Z" });
  return { after, ...built };
}

describe("change engine", () => {
  it("creates one pickup item per language that has text", () => {
    const { after, items } = change(base, "Keep the door shut.");
    expect(after.version).toBe(2);
    expect(items.map((item) => [item.code, item.wasRecorded])).toEqual([["fr", true], ["de", false]]);
  });

  it("raises nothing for a spacing-only edit", () => {
    const result = applyEdit(base, edit("Keep  the door closed. "));
    expect(result.kind).toBe("spacing");
    expect(result.line.version).toBe(1);
  });

  it("counts a speaker or limit change as a change", () => {
    expect(classifyEdit(base, edit(base.text, "2.5"))).toBe("change");
    expect(classifyEdit(base, { ...edit(base.text), speaker: "Host" })).toBe("change");
    expect(classifyEdit(base, { ...edit(base.text), notes: "Warmly" })).toBe("none");
  });

  it("proposes no change by rule only when the recorded text comes back", () => {
    const first = change(base, "Keep the door shut.");
    expect(first.proposals).toEqual([]);
    const second = change(first.after, "Keep the door closed.", "cs2", first.items);
    expect(second.proposals.map((proposal) => [proposal.code, proposal.source, proposal.verdict]))
      .toEqual([["fr", "rule", "no_change"]]);
    expect(second.carried.map((item) => item.carriedInto)).toEqual(["cs2", "cs2"]);
  });

  it("compares against the text that was recorded when edits stack up", () => {
    const first = change(base, "Keep the door shut.");
    const second = change(first.after, "Keep the gate shut.", "cs2", first.items);
    expect(second.items.find((item) => item.code === "fr")?.before).toBe("Keep the door closed.");
  });

  it("totals the impact while typing", () => {
    const languages = ["fr", "de", "ja"].map((code) =>
      language(code, { currency: "EUR", perLine: "10", sessionMinimum: "50", perWord: "0.2" }));
    const impact = impactOf([{ before: base, after: edit("Keep the door shut.") }], languages);
    expect(impact).toMatchObject({ lines: 1, recorded: ["fr"], unrecorded: ["de", "ja"], totalLanguages: 3 });
    expect(impact.cost.totals).toEqual([{ currency: "EUR", amount: "50.20" }]);
    expect(impactOf([{ before: base, after: edit(" Keep the door closed.") }], languages).lines).toBe(0);
  });
});

describe("pinning", () => {
  const item = (toVersion: number, status: PickupItem["status"], carriedInto: string | null = null): PickupItem => {
    const source = change(base, "Keep the door shut.").items[0];
    if (!source) throw new Error("no item");
    return { ...source, toVersion, status, carriedInto };
  };

  it("pins text at the lock and leaves gaps unpinned", () => {
    const draft = withLanguage(withLanguage(base, "fr", { pinnedVersion: null }), "de", { pinnedVersion: null });
    const pinned = pinAll(draft);
    expect(pinned.languages.fr?.pinnedVersion).toBe(1);
    expect(pinned.languages.ja?.pinnedVersion).toBeNull();
  });

  it("does not let a later no-change jump over an undelivered re-record", () => {
    expect(advancePin(1, [item(2, "sent"), item(3, "in_step")])).toBe(1);
    expect(advancePin(1, [item(2, "in_step"), item(3, "in_step")])).toBe(3);
    expect(advancePin(1, [item(2, "needs_verdict", "cs2"), item(3, "in_step")])).toBe(3);
  });

  it("names every cell state", () => {
    const { after } = change(base, "Keep the door shut.");
    const french = after.languages.fr;
    if (!french) throw new Error("no French");
    expect(isBehind(after, french)).toBe(true);
    expect(cellState(after, french, false)).toBe("behind");
    expect(cellState(after, french, true)).toBe("pickup_open");
    expect(cellState(base, base.languages.fr, false)).toBe("in_step");
    expect(cellState(base, base.languages.de, false)).toBe("translated");
    expect(cellState(base, base.languages.ja, false)).toBe("not_translated");
  });
});
