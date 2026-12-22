import { describe, expect, it } from "vitest";
import { loadPractice } from "../src/practice/load";
import { decide } from "../src/services/review";
import { refreshPeople } from "../src/services/privacy";
import type { AccountUpdate, ReportedAccount } from "../src/services/privacy";
import { fakeDeps } from "./fakes";

async function withDecision() {
  const world = fakeDeps();
  const { productionId } = await loadPractice(world.deps);
  const item = (await world.store.list("pickup_items", { productionId })).find((entry) => entry.code === "fr");
  if (!item) throw new Error("No French pickup");
  await decide(world.deps, { itemId: item.id, decision: { how: "approve" } });
  const me = await world.jira.me();
  const run = async (updates: AccountUpdate[], name: string | null = null) => {
    const reported: ReportedAccount[] = [];
    await refreshPeople({
      store: world.store, currentName: async () => name,
      report: async (accounts) => { reported.push(...accounts); return updates; },
    });
    return reported;
  };
  const read = async () => ({
    production: await world.store.get("productions", productionId),
    item: await world.store.get("pickup_items", item.id),
    text: JSON.stringify([
      await world.store.list("productions", {}), await world.store.list("change_sets", {}), await world.store.list("pickup_items", {}),
      await world.store.list("proposals", {}), await world.store.list("edit_log", {}), await world.store.list("master_lines", {}),
    ]),
  });
  return { me, run, read };
}

describe("personal data", () => {
  it("reports each stored account once and changes nothing when Atlassian has no updates", async () => {
    const { me, run, read } = await withDecision();
    const before = await read();
    const reported = await run([]);
    expect(reported.map((entry) => entry.accountId)).toEqual([me.id]);
    expect(await read()).toEqual(before);
  });

  it("erases a closed account everywhere", async () => {
    const { me, run, read } = await withDecision();
    expect((await read()).text).toContain(me.name);
    await run([{ accountId: me.id, status: "closed" }]);
    const after = await read();
    expect(after.text).not.toContain(me.name);
    expect(after.text).not.toContain(`"${me.id}"`);
    expect(after.production?.lock?.by.name).toBe("Former user");
    expect(after.item?.status).not.toBe("needs_verdict");
    expect(await run([])).toEqual([]);
  });

  it("refreshes a changed name", async () => {
    const { me, run, read } = await withDecision();
    await run([{ accountId: me.id, status: "updated" }], "New Name");
    const after = await read();
    expect(after.item?.decidedByName).toBe("New Name");
    expect(after.production?.createdBy).toEqual({ id: me.id, name: "New Name" });
    expect(after.text).not.toContain(me.name);
  });
});
