import { describe, expect, it } from "vitest";
import { duplicateIds, lineIdMaker, matchRows, numberRepeats, similarity } from "../src/core/matching";
import { line, row } from "./helpers";

const master = [
  line("L-001", "Welcome to the harbour museum."),
  line("L-002", "Please keep your ticket with you."),
  line("L-003", "The lift is on your left."),
  line("L-004", "Turn off your phone before the film starts."),
];
const kinds = (result: ReturnType<typeof matchRows>) => result.rows.map((entry) => entry.kind);

describe("matching", () => {
  it("matches by line ID even when the text is rewritten", () => {
    const result = matchRows(master, [
      row(0, "Hello and good morning.", { lineId: "L-001" }),
      row(1, "Please keep your ticket with you.", { lineId: "L-002" }),
    ]);
    expect(kinds(result)).toEqual(["changed", "unchanged"]);
    expect(result.removed).toEqual(["m-L-003", "m-L-004"]);
  });

  it("reports only the line that moved when IDs are stripped", () => {
    const result = matchRows(master, [
      row(0, "Turn off your phone before the film starts."),
      row(1, "Welcome to the harbour museum."),
      row(2, "Please keep your ticket with you."),
      row(3, "The lift is on your left."),
    ]);
    expect(kinds(result)).toEqual(["moved", "unchanged", "unchanged", "unchanged"]);
  });

  it("does not call lines moved when a row is inserted or deleted above them", () => {
    const result = matchRows(master, [
      row(0, "A completely new opening sentence about boats."),
      row(1, "Please keep your ticket with you."),
      row(2, "The lift is on your left."),
      row(3, "Turn off your phone before the film starts."),
    ]);
    expect(kinds(result)).toEqual(["new", "unchanged", "unchanged", "unchanged"]);
    expect(result.removed).toEqual(["m-L-001"]);
  });

  it("matches a small edit without an ID and flags a larger one as unclear", () => {
    const result = matchRows(master, [
      row(0, "Welcome to the harbour museums."),
      row(1, "Please keep the ticket with you at all times."),
    ]);
    expect(result.rows[0]).toMatchObject({ kind: "changed", masterLineId: "m-L-001" });
    expect(result.rows[1]).toMatchObject({ kind: "unclear" });
  });

  it("treats near-duplicate lines as unclear instead of guessing", () => {
    const near = [
      line("L-001", "Press the green button to open door number 1."),
      line("L-002", "Press the green button to open door number 2."),
    ];
    const result = matchRows(near, [row(0, "Press the green button to open door number 3.")]);
    expect(result.rows[0]).toMatchObject({ kind: "unclear" });
    expect(result.removed).toEqual([]);
  });

  it("asks when repeated lines appear a different number of times", () => {
    const repeated = [line("L-001", "Yes."), line("L-002", "Yes.")];
    expect(kinds(matchRows(repeated, [row(0, "Yes.")]))).toEqual(["unclear"]);
    expect(kinds(matchRows(repeated, [row(0, "Yes."), row(1, "Yes.")]))).toEqual(["unchanged", "unchanged"]);
  });

  it("applies the producer's decisions until nothing is unclear", () => {
    const incoming = [row(0, "Please keep the ticket with you at all times.")];
    expect(kinds(matchRows(master, incoming, [{ row: 0, action: "same", masterLineId: "m-L-002" }]))).toEqual(["changed"]);
    expect(kinds(matchRows(master, incoming, [{ row: 0, action: "new" }]))).toEqual(["new"]);
    expect(kinds(matchRows(master, incoming, [{ row: 0, action: "skip" }]))).toEqual([]);
  });

  it("matches the same text only for the same speaker", () => {
    const two = [line("L-001", "Follow me.", { speaker: "Anna" }), line("L-002", "Follow me.", { speaker: "Ben" })];
    const result = matchRows(two, [row(0, "Follow me.", { speaker: "Ben" }), row(1, "Follow me.", { speaker: "Anna" })]);
    expect(result.rows.map((entry) => (entry.kind === "unclear" || entry.kind === "new" ? null : entry.masterLineId)))
      .toEqual(["m-L-002", "m-L-001"]);
  });

  it("handles 1,000 shuffled lines without IDs", () => {
    const words = ["harbour", "crane", "signal", "engine", "ladder", "compass", "anchor", "beacon", "cargo", "deck"];
    const texts = Array.from({ length: 1000 }, (_, i) =>
      [...String(i).padStart(3, "0")].map((digit) => words[Number(digit)]).join(" ") + ` sits beside the ${words[i % 7]}`);
    const long = texts.map((text, i) => line(`L-${i + 1}`, text));
    const result = matchRows(long, [...texts].reverse().map((text, i) => row(i, text)));
    expect(result.rows.filter((entry) => entry.kind === "moved")).toHaveLength(999);
    expect(result.removed).toEqual([]);
  });

  it("measures similarity after levelling quotes and spacing", () => {
    expect(similarity("Don\u2019t  run", "don't run")).toBe(1);
    expect(similarity("abcd", "abcx")).toBe(0.75);
  });
});

describe("line IDs", () => {
  it("continues the numbering in use and never repeats an ID", () => {
    const make = lineIdMaker(["L-002", "INTRO"]);
    expect([make(), make()]).toEqual(["L-003", "L-004"]);
  });
  it("counts and numbers repeats", () => {
    expect(duplicateIds(["1", "1", "2", null, ""])).toBe(2);
    expect(numberRepeats(["1", "1", "1-2", null])).toEqual(["1", "1-3", "1-2", "L-001"]);
  });
});
