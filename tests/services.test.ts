import { beforeEach, describe, expect, it } from "vitest";
import { loadPractice } from "../src/practice/load";
import { lineContext, pickupQueue, proposeVerdict } from "../src/services/agent";
import { decide, approveFitting, viewChangeSet } from "../src/services/review";
import { finishSend, recreateSubtask, sendStep } from "../src/services/send";
import { cellText, markRecorded, viewAgentRecord, viewLanguage, viewSync, writeSyncReport } from "../src/services/studio";
import { addLines, createProduction, listProductions, lockMaster, removeStep, saveRouting, saveSettings, viewProduction } from "../src/services/productions";
import { getLines, saveEdits, saveImport, saveLanguageText, saveMasterCell, setRecorded, stagePart } from "../src/services/lines";
import { accountFrom } from "../src/core/account";
import type { ImportPlan } from "../src/shared/api";
import { fakeDeps } from "./fakes";
import { row } from "./helpers";

let world = fakeDeps();
let productionId = "";

async function linesOf(id = productionId) {
  return (await getLines(world.deps, { productionId: id, offset: 0, limit: 500 })).lines;
}
async function connect(subtaskTypeId: string | null = "11") {
  await saveSettings(world.deps, {
    productionId,
    settings: {
      name: "Harbour crane safety course", budget: null, rates: {},
      jira: { projectId: "1", projectKey: "PICK", projectName: "Pickups demo", subtaskTypeId, parentTypeId: "10" },
      confluence: { spaceId: "7", spaceKey: "LOC", spaceName: "Localization", parentPageId: "70", parentPageTitle: null },
    },
  });
}
async function editLine(index: number, text: string) {
  const line = (await linesOf())[index];
  if (!line) throw new Error("no line");
  const saved = await saveEdits(world.deps, {
    productionId, edits: [{ masterLineId: line.id, rev: line.rev, speaker: line.speaker, text, limit: line.limit, notes: line.notes }],
  });
  if (!saved.ok) throw new Error("conflict");
  return saved.changeSetId;
}
const first = () => `${productionId}-CS-1`;

beforeEach(async () => {
  world = fakeDeps();
  productionId = (await loadPractice(world.deps)).productionId;
});

describe("practice production", () => {
  it("loads once, locked, with a change set waiting", async () => {
    expect((await loadPractice(world.deps)).productionId).toBe(productionId);
    const { productions } = await listProductions(world.deps);
    expect(productions).toHaveLength(1);
    expect(productions[0]).toMatchObject({ practice: true, languages: 6, lines: 20, locked: true, openPickups: 12 });
    const { items } = await viewChangeSet(world.deps, first());
    expect(items.filter((item) => item.proposal?.fit === "too_long").map((item) => item.code)).toEqual(["de"]);
  });

  it("removes every row, Jira item and page it created", async () => {
    await connect();
    await approveFitting(world.deps, { changeSetId: first(), code: "fr" });
    await sendStep(world.deps, { changeSetId: first(), code: "fr" });
    expect(world.jira.issues.size).toBe(2);
    expect(world.confluence.pages.size).toBe(2);
    while (!(await removeStep(world.deps, productionId)).done);
    expect([world.jira.issues.size, world.confluence.pages.size, world.store.size()]).toEqual([0, 0, 0]);
  });
});

describe("editing", () => {
  it("creates pickups only for languages with text and prices the change", async () => {
    const id = await editLine(11, "Stop work when the wind passes thirty kilometres an hour.");
    const { items } = await viewChangeSet(world.deps, id);
    expect(items).toHaveLength(6);
    expect(items.filter((item) => item.wasRecorded).map((item) => item.code).sort()).toEqual(["de", "es", "fr", "ja"]);
    const view = await viewProduction(world.deps, productionId);
    // 85 + 95 + 75 + 120 session minimums, plus one word at 0.14 + 0.16 + 0.12 + 0.20.
    expect(view.changeSets[0]?.cost.everything.totals).toEqual([{ currency: "EUR", amount: "375.62" }]);
  });

  it("reports a conflict instead of overwriting a newer edit", async () => {
    const line = (await linesOf())[11];
    if (!line) throw new Error("no line");
    await editLine(11, "Stop work when the wind passes thirty kilometres an hour.");
    const late = await saveEdits(world.deps, {
      productionId, edits: [{ masterLineId: line.id, rev: line.rev, speaker: line.speaker, text: "Other", limit: line.limit, notes: "" }],
    });
    expect(late).toMatchObject({ ok: false, conflict: { text: "Stop work when the wind passes thirty kilometres an hour." } });
  });

  it("creates no change set for a spacing-only edit", async () => {
    await expect(editLine(11, "Stop work when the wind  passes forty kilometres an hour.")).rejects.toThrow("Only spacing");
    expect((await viewProduction(world.deps, productionId)).changeSets).toHaveLength(1);
  });

  it("pins text added after the lock and refuses to tick over an open pickup", async () => {
    const line = (await linesOf())[18];
    if (!line) throw new Error("no line");
    await saveLanguageText(world.deps, { productionId, masterLineId: line.id, code: "pt-br", before: "", text: "Você está pronto para o teste." });
    expect((await linesOf())[18]?.languages["pt-br"]).toMatchObject({ pinnedVersion: 1, recorded: false });
    const open = (await linesOf())[5];
    await expect(setRecorded(world.deps, { productionId, masterLineId: open?.id ?? "", code: "fr", recorded: true })).rejects.toThrow("open pickup");
    await expect(saveMasterCell(world.deps, {
      productionId, masterLineId: line.id, rev: line.rev, edit: { speaker: "x", text: "x", limit: null, notes: "" },
    })).rejects.toThrow("locked");
  });
});

describe("approval", () => {
  const item = async (code: string, index: number) => {
    const found = (await viewChangeSet(world.deps, first())).items.filter((entry) => entry.code === code)[index];
    if (!found) throw new Error("no item");
    return found;
  };

  it("refuses a draft that is too long until it is shortened", async () => {
    const german = await item("de", 1);
    await expect(decide(world.deps, { itemId: german.id, decision: { how: "approve" } })).rejects.toThrow("Too long");
    await decide(world.deps, { itemId: german.id, decision: { how: "edit", text: "Halten Sie mindestens fünfzehn Meter Abstand, solange der Kran fährt." } });
    expect(await item("de", 1)).toMatchObject({ status: "approved", verdict: "re_record", proposal: { outcome: "edited" } });
  });

  it("asks for a reason to overrule and flips the verdict", async () => {
    const french = await item("fr", 1);
    await expect(decide(world.deps, { itemId: french.id, decision: { how: "overrule", reason: " ", text: null } })).rejects.toThrow("Say briefly");
    await decide(world.deps, { itemId: french.id, decision: { how: "overrule", reason: "The site sign shows the distance.", text: null } });
    expect(await item("fr", 1)).toMatchObject({ status: "in_step", verdict: "no_change", overruleReason: "The site sign shows the distance." });
  });

  it("lets only listed reviewers approve or send", async () => {
    await saveRouting(world.deps, { productionId, routing: [
      { code: "fr", team: null, lead: null, reviewers: [{ id: "u3", name: "Luc Martin" }], routingSource: "by_hand" },
    ] });
    await connect();
    await expect(decide(world.deps, { itemId: (await item("fr", 0)).id, decision: { how: "approve" } })).rejects.toThrow("Only the listed reviewers");
    await expect(sendStep(world.deps, { changeSetId: first(), code: "fr" })).rejects.toThrow("Only the listed reviewers");
    await decide({ ...world.deps, accountId: "u3" }, { itemId: (await item("fr", 0)).id, decision: { how: "approve" } });
    expect((await item("fr", 0)).status).toBe("in_step");
  });
});

describe("sending", () => {
  async function largeChange() {
    const lines = await linesOf();
    const saved = await saveEdits(world.deps, {
      productionId,
      edits: lines.slice(6, 18).map((line) => ({
        masterLineId: line.id, rev: line.rev, speaker: line.speaker, text: `${line.text} Always.`, limit: line.limit, notes: line.notes,
      })),
    });
    if (!saved.ok) throw new Error("conflict");
    for (const item of (await viewChangeSet(world.deps, saved.changeSetId)).items.filter((entry) => entry.code === "fr")) {
      await decide(world.deps, { itemId: item.id, decision: { how: "by_hand", verdict: "re_record", text: "Toujours." } });
    }
    await connect();
    return { changeSetId: saved.changeSetId, code: "fr" };
  }

  it("creates only what is missing after a partial failure", async () => {
    const target = await largeChange();
    world.jira.allowance = 7;
    expect(await sendStep(world.deps, target)).toMatchObject({ created: 7, total: 12, done: false, error: "Jira refused some sub-tasks." });
    world.jira.allowance = Infinity;
    expect(await sendStep(world.deps, target)).toMatchObject({ created: 12, done: true });
    expect(world.jira.issues.size).toBe(13);
    expect(new Set([...world.jira.issues.values()].map((issue) => issue.summary)).size).toBe(13);
  });

  it("adopts sub-tasks whose keys were lost instead of creating them twice", async () => {
    const target = await largeChange();
    world.jira.allowance = 5;
    await sendStep(world.deps, target);
    world.jira.allowance = Infinity;
    const items = await world.store.list("pickup_items", { productionId, parentId: target.changeSetId });
    await world.store.put("pickup_items", items.filter((item) => item.code === "fr").map((item) => ({ ...item, jiraIssueKey: null, status: "approved" as const })));
    expect(await sendStep(world.deps, target)).toMatchObject({ created: 12, done: true });
    expect(world.jira.issues.size).toBe(13);
  });

  it("writes the studio's columns, routing and labels", async () => {
    await saveRouting(world.deps, { productionId, routing: [{
      code: "fr", team: { id: "t1", name: "French studio" }, lead: { id: "u3", name: "Luc Martin" }, reviewers: [], routingSource: "teamwork_graph",
    }] });
    const target = await largeChange();
    const { send } = await sendStep(world.deps, target);
    await finishSend(world.deps, { ...target, attached: true });
    const parent = world.jira.issues.get(send.parentKey ?? "");
    expect(parent).toMatchObject({ teamId: "t1", assigneeId: "u3", labels: ["pickups", "pickups-fr", "pickups-practice"] });
    const page = world.confluence.pages.get(send.pageId ?? "");
    expect(page?.title).toBe("Harbour crane safety course: pickup script, French, CS-2");
    expect([...(page?.body ?? "").matchAll(/<th><p>(.*?)<\/p>/g)].map((match) => match[1]))
      .toEqual(["Line ID", "Speaker", "English master", "Max seconds", "Direction", "French", "Previous text", "Change note"]);
  });
});

describe("studio and sync", () => {
  it("goes back in step when lines are marked recorded or closed in Jira", async () => {
    await connect();
    for (const code of ["fr", "es", "ja", "ar", "pt-br"]) {
      await approveFitting(world.deps, { changeSetId: first(), code });
      await sendStep(world.deps, { changeSetId: first(), code });
    }
    expect((await approveFitting(world.deps, { changeSetId: first(), code: "de" })).approved).toBe(1);
    let sync = await viewSync(world.deps, productionId);
    expect(sync.matrix.rows.map((entry) => entry.cells.map(cellText)[0])).toEqual(
      ["With studio (1)", "Awaiting verdicts (1)", "With studio (1)", "With studio (1)", "With studio (1)", "With studio (1)"]);
    for (const issue of world.jira.issues.values()) if (issue.parentKey) issue.done = true;
    const german = (await viewChangeSet(world.deps, first())).items.find((item) => item.code === "de" && item.status === "needs_verdict");
    await decide(world.deps, { itemId: german?.id ?? "", decision: { how: "edit", text: "Mindestens fünfzehn Meter Abstand." } });
    await sendStep(world.deps, { changeSetId: first(), code: "de" });
    await markRecorded(world.deps, { productionId, code: "de", itemIds: [german?.id ?? ""] });
    sync = await viewSync(world.deps, productionId);
    expect(sync.matrix.inStep).toBe(6);
    await writeSyncReport(world.deps, productionId);
    expect([...world.confluence.pages.values()].at(-1)?.body).toContain("All 6 languages are back in step with the master.");
  });

  it("offers to recreate a sub-task deleted in Jira", async () => {
    await connect();
    await approveFitting(world.deps, { changeSetId: first(), code: "fr" });
    await sendStep(world.deps, { changeSetId: first(), code: "fr" });
    for (const [key, issue] of world.jira.issues) if (issue.parentKey) world.jira.issues.delete(key);
    const missing = (await viewLanguage(world.deps, { productionId, code: "fr" })).groups[0]?.items[0];
    expect(missing?.jiraMissing).toBe(true);
    await recreateSubtask(world.deps, missing?.id ?? "");
    expect((await viewLanguage(world.deps, { productionId, code: "fr" })).groups[0]?.items[0]?.jiraMissing).toBe(false);
  });
});

describe("agent actions", () => {
  it("proposes but never changes a pickup's state", async () => {
    const id = await editLine(11, "Stop work when the wind passes thirty kilometres an hour.");
    const queue = await pickupQueue(world.deps, { changeSetId: id, language: "French" });
    expect(queue).toMatchObject({ changeSetId: id, remaining: 0, items: [{ lineId: "HC-012" }] });
    const itemId = `${id}.${productionId}-12.fr`;
    expect(await lineContext(world.deps, { pickupItemId: itemId })).toMatchObject({ language: "French", alreadyRecorded: true, maximumDraftCharacters: 88 });
    const draft = "Arrêtez le travail quand le vent dépasse trente kilomètres à l'heure.";
    const stored = await proposeVerdict(world.deps, {
      pickupItemId: itemId, verdict: "re_record", reason: "The limit changed.", draftText: draft, status: "approved", accountId: "someone",
    });
    expect(stored).toMatchObject({ stored: true, fit: "fits" });
    const item = (await viewChangeSet(world.deps, id)).items.find((entry) => entry.id === itemId);
    expect(item).toMatchObject({ status: "needs_verdict", verdict: null, proposal: { source: "agent", draft } });
    expect(await pickupQueue(world.deps, { changeSetId: id, language: "fr" })).toMatchObject({ items: [] });
  });

  it("refuses malformed proposals and records drafts that are too long", async () => {
    const id = await editLine(11, "Stop work when the wind passes thirty kilometres an hour.");
    const pickupItemId = `${id}.${productionId}-12.fr`;
    expect(await proposeVerdict(world.deps, { pickupItemId, verdict: "approved", reason: "x" })).toMatchObject({ stored: false });
    expect(await proposeVerdict(world.deps, { pickupItemId, verdict: "re_record", reason: "x" })).toMatchObject({ stored: false });
    expect(await proposeVerdict(world.deps, { pickupItemId, verdict: "re_record", reason: "x", draftText: "mot ".repeat(60) })).toMatchObject({ fit: "too_long" });
    expect(await viewAgentRecord(world.deps, productionId)).toMatchObject({ made: 1, refusedForLength: 1, pending: 1 });
  });

  it("answers cost and status questions without a language", async () => {
    expect(await pickupQueue(world.deps, {})).toMatchObject({ productions: [{ changeSets: [{ name: "CS-1", linesChanged: 2 }] }] });
  });

  it("reads the person from context, never from inputs", () => {
    expect(accountFrom({ accountId: "typed" }, {})).toBeNull();
    expect(accountFrom({ accountId: "typed" }, { principal: { accountId: "real" } })).toBe("real");
  });
});

describe("import", () => {
  async function commit(plan: ImportPlan) {
    const body = JSON.stringify(plan);
    const half = Math.ceil(body.length / 2);
    await stagePart(world.deps, { productionId, stageId: "s", part: 0, body: body.slice(0, half) });
    await stagePart(world.deps, { productionId, stageId: "s", part: 1, body: body.slice(half) });
    return saveImport(world.deps, { productionId, stageId: "s", parts: 2 });
  }

  it("saves changed, new, removed and moved lines as one change set", async () => {
    const lines = await linesOf();
    const [a, b, c] = lines;
    if (!a || !b || !c) throw new Error("no lines");
    const { changeSetId } = await commit({
      changed: [{ masterLineId: b.id, edit: { speaker: b.speaker, text: "It takes about thirty minutes.", limit: b.limit, notes: b.notes }, kept: {} }],
      added: [{ row: row(20, "A brand new line."), position: 20 }], removed: [a.id], positions: [[c.id, 1]],
      revs: Object.fromEntries(lines.map((line) => [line.id, line.rev])),
    });
    const view = await viewChangeSet(world.deps, changeSetId ?? "");
    expect(view.changeSet.changes.map((change) => change.kind)).toEqual(["edited", "removed", "added"]);
    expect(view.items).toHaveLength(6);
    const after = await linesOf();
    expect(after.find((line) => line.text === "A brand new line.")?.lineId).toBe("L-001");
    expect(after.find((line) => line.id === a.id)?.removed).toBe(true);
  });

  it("imports a new production in chunks and pins it at the lock", async () => {
    const created = await createProduction(world.deps, {
      name: "Course", languages: [{ code: "fr", name: "French" }],
      layout: { sheetName: "S", headerRow: 0, headerRows: [], merges: [], rightToLeft: false, addedLineId: true,
        columns: [{ index: 0, header: "Text", width: null, role: { kind: "master" } }] },
    });
    const chunk = [0, 1].map((index) => ({ ...row(index, `Line ${index}`, { lineId: `L-00${index + 1}` }), languages: { fr: { text: index ? "" : "Un", recorded: false } } }));
    await addLines(world.deps, { ...created, rows: chunk, startPosition: 0, last: false });
    await addLines(world.deps, { ...created, rows: chunk, startPosition: 0, last: true });
    await lockMaster(world.deps, created.productionId);
    const lines = await linesOf(created.productionId);
    expect(lines.map((line) => line.languages.fr?.pinnedVersion)).toEqual([1, null]);
  });
});
