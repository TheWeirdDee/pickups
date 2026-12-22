import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPractice } from "../src/practice/load";
import { approveFitting, viewChangeSet } from "../src/services/review";
import { recreateSubtask, sendStep } from "../src/services/send";
import { saveSettings, viewProduction } from "../src/services/productions";
import { getLines, saveEdits, saveImport, saveLanguageText, stagePart } from "../src/services/lines";
import type { ImportPlan } from "../src/shared/api";
import { fakeDeps } from "./fakes";
import { row } from "./helpers";

let world = fakeDeps();
let productionId = "";

const linesOf = async () => (await getLines(world.deps, { productionId, offset: 0, limit: 500 })).lines;
async function lineAt(index: number) {
  const line = (await linesOf())[index];
  if (!line) throw new Error("no line");
  return line;
}
async function edit(index: number, text: string) {
  const { id, rev, speaker, limit, notes } = await lineAt(index);
  return saveEdits(world.deps, { productionId, edits: [{ masterLineId: id, rev, speaker, text, limit, notes }] });
}
async function plan(change: Partial<ImportPlan>): Promise<ImportPlan> {
  return { changed: [], added: [], removed: [], positions: [], revs: Object.fromEntries((await linesOf()).map((line) => [line.id, line.rev])), ...change };
}
async function commit(stageId: string, value: ImportPlan) {
  await stagePart(world.deps, { productionId, stageId, part: 0, body: JSON.stringify(value) });
  return saveImport(world.deps, { productionId, stageId, parts: 1 });
}
async function connect(subtaskTypeId: string | null) {
  await saveSettings(world.deps, { productionId, settings: {
    name: "Course", budget: null, rates: {},
    jira: { projectId: "1", projectKey: "PICK", projectName: "Demo", subtaskTypeId, parentTypeId: "10" },
    confluence: { spaceId: "7", spaceKey: "LOC", spaceName: "Loc", parentPageId: "70", parentPageTitle: null },
  } });
  await approveFitting(world.deps, { changeSetId: `${productionId}-CS-1`, code: "fr" });
}

beforeEach(async () => {
  world = fakeDeps();
  productionId = (await loadPractice(world.deps)).productionId;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("imports beside other edits", () => {
  it("refuses an import prepared before someone else's edit", async () => {
    const line = await lineAt(11);
    const old = await plan({ changed: [{ masterLineId: line.id, edit: { speaker: line.speaker, text: "From the file.", limit: line.limit, notes: "" }, kept: {} }] });
    await edit(11, "From a person.");
    await expect(commit("a", old)).rejects.toThrow("HC-012 changed after you opened this import");
    expect((await lineAt(11)).text).toBe("From a person.");
    expect((await edit(12, "The next save still works.")).ok).toBe(true);
  });

  it("never gives two imports the same line ID", async () => {
    const [a, b] = await Promise.all(["One", "Two"].map((text) => plan({ added: [{ row: row(20, text), position: 20 }] })));
    if (!a || !b) throw new Error("no plan");
    const results = await Promise.allSettled([commit("a", a), commit("b", b)]);
    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") await commit(index ? "b" : "a", index ? b : a);
    }
    const lines = await linesOf();
    expect(lines).toHaveLength(22);
    expect(lines.filter((line) => line.text === "One" || line.text === "Two")).toHaveLength(2);
    expect(new Set(lines.map((line) => line.lineId)).size).toBe(22);
  });

  it("keeps a translation saved while a master edit is being applied", async () => {
    const put = world.store.put.bind(world.store);
    const line = await lineAt(11);
    let done = false;
    world.store.put = async (name, documents) => {
      await put(name, documents);
      if (name !== "staged" || done) return;
      done = true;
      await saveLanguageText(world.deps, { productionId, masterLineId: line.id, code: "ar", before: line.languages.ar?.text ?? "", text: "new" });
    };
    expect((await edit(11, "Stop at thirty.")).ok).toBe(true);
    expect(await lineAt(11)).toMatchObject({ text: "Stop at thirty.", languages: { ar: { text: "new" } } });
  });
});

describe("interrupted saves", () => {
  it("always ends with both the edit and its pickups, or neither", async () => {
    for (let failAt = 1; failAt < 40; failAt += 1) {
      world = fakeDeps();
      productionId = (await loadPractice(world.deps)).productionId;
      const { store } = world;
      const put = store.put.bind(store);
      const swap = store.swap.bind(store);
      let writes = 0;
      // Fails one write, as a dropped database call would.
      const count = () => { writes += 1; if (writes === failAt) throw new Error("write failed"); };
      store.put = async (name, documents) => { count(); await put(name, documents); };
      store.swap = async (name, document, rev) => { count(); return swap(name, document, rev); };
      const failed = await edit(11, "Stop at thirty.").then(() => false, () => true);
      store.put = put;
      store.swap = swap;
      const stuck = await store.get("productions", productionId);
      if (stuck?.saving) await store.put("productions", [{ ...stuck, saving: { ...stuck.saving, at: new Date(0).toISOString() } }]);
      const view = await viewProduction(world.deps, productionId);
      const changed = (await lineAt(11)).text === "Stop at thirty.";
      const set = view.changeSets.find((entry) => entry.number === 2);
      expect({ failAt, set: set !== undefined, items: set?.languageLines ?? 0 }).toEqual({ failAt, set: changed, items: changed ? 6 : 0 });
      expect(view.production.saving ?? null).toBeNull();
      if (!changed) expect((await edit(11, "Stop at thirty.")).ok).toBe(true);
      expect(await store.count("staged", productionId)).toBe(0);
      if (!failed && writes < failAt) return;
    }
    throw new Error("never ran clean");
  });
});

describe("sending", () => {
  it("creates one parent when two people send at once", async () => {
    await connect("11");
    const input = { changeSetId: `${productionId}-CS-1`, code: "fr" };
    const results = await Promise.allSettled([sendStep(world.deps, input), sendStep(world.deps, input)]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await sendStep(world.deps, input)).toMatchObject({ done: true });
    expect([...world.jira.issues.values()].filter((issue) => issue.typeId === "10")).toHaveLength(1);
    expect(world.jira.issues.size).toBe(2);
    expect(world.confluence.pages.size).toBe(2);
  });

  it("links a task on retry when the first link failed", async () => {
    await connect(null);
    const input = { changeSetId: `${productionId}-CS-1`, code: "fr" };
    world.jira.linkFailures = 1;
    await expect(sendStep(world.deps, input)).rejects.toThrow("link refused");
    expect(await sendStep(world.deps, input)).toMatchObject({ done: true });
    expect(world.jira.issues.size).toBe(2);
    expect(world.jira.links).toEqual([["PICK-1", "PICK-2"]]);
  });

  it("links a recreated task without creating it twice", async () => {
    await connect(null);
    const input = { changeSetId: `${productionId}-CS-1`, code: "fr" };
    await sendStep(world.deps, input);
    const item = (await viewChangeSet(world.deps, input.changeSetId)).items.find((entry) => entry.jiraIssueKey === "PICK-2");
    if (!item) throw new Error("no item");
    const { proposal, ...own } = item;
    expect(proposal).not.toBeNull();
    await world.store.put("pickup_items", [{ ...own, jiraMissing: true }]);
    world.jira.linkFailures = 1;
    await expect(recreateSubtask(world.deps, item.id)).rejects.toThrow("link refused");
    await sendStep(world.deps, input);
    expect(world.jira.links).toEqual([["PICK-1", "PICK-2"], ["PICK-1", "PICK-3"]]);
  });
});
