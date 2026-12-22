import type { PickupItem, Production } from "../core/types";
import type { AgentRecord, LanguageView, Payload, Result, SyncView } from "../shared/api";
import type { Deps } from "./deps";
import { isOpen } from "../core/pinning";
import { languageInStep, syncMatrix } from "../core/sync";
import type { SyncCell } from "../core/sync";
import { UserError, allLines, changeItem, changeSetName, getProduction, languageOf } from "./deps";
import { reviewItems, settlePin } from "./review";
import { reportBody } from "./documents";

async function finish(deps: Deps, item: PickupItem): Promise<void> {
  await changeItem(deps, item.id, (current) => ({ ...current, status: "in_step", jiraMissing: false }));
  await settlePin(deps, item, { recorded: true });
}

/** Picks up sub-tasks closed or deleted in Jira since the last visit. */
export async function readJira(deps: Deps, productionId: string, code?: string): Promise<void> {
  const sent = (await deps.store.list("pickup_items", { productionId })).filter((item) =>
    item.status === "sent" && item.jiraIssueKey !== null && !item.jiraMissing && (code === undefined || item.code === code));
  const keys = sent.flatMap((item) => (item.jiraIssueKey ? [item.jiraIssueKey] : []));
  if (keys.length === 0) return;
  const { done, missing } = await deps.jira.states(keys);
  for (const item of sent) {
    const key = item.jiraIssueKey ?? "";
    if (done.includes(key)) await finish(deps, item);
    else if (missing.includes(key)) await changeItem(deps, item.id, (current) => ({ ...current, jiraMissing: true }));
  }
}

export async function viewLanguage(deps: Deps, input: Payload<"getLanguage">): Promise<LanguageView> {
  const { productionId, code } = input;
  languageOf(await getProduction(deps, productionId), code);
  await readJira(deps, productionId, code);
  const [changeSets, items, proposals, lines] = await Promise.all([
    deps.store.list("change_sets", { productionId }),
    deps.store.list("pickup_items", { productionId }),
    deps.store.list("proposals", { productionId }),
    allLines(deps, productionId),
  ]);
  const own = items.filter((item) => item.code === code);
  const byId = new Map(lines.map((line) => [line.id, line]));
  return {
    inStep: languageInStep(code, lines, own),
    groups: changeSets.reverse().flatMap((set) => {
      const open = own.filter((item) => item.changeSetId === set.id && isOpen(item));
      return open.length === 0 ? [] : [{
        changeSet: { id: set.id, number: set.number },
        items: reviewItems(open, proposals, byId), send: set.sends[code] ?? null,
      }];
    }),
  };
}

const CLOSES_PER_CALL = 15;

export async function markRecorded(deps: Deps, input: Payload<"markRecorded">): Promise<Result<"markRecorded">> {
  if (input.itemIds.length > CLOSES_PER_CALL) throw new UserError(`Mark up to ${CLOSES_PER_CALL} lines at a time.`);
  const notClosed: string[] = [];
  for (const id of input.itemIds) {
    const item = await deps.store.get("pickup_items", id);
    if (!item || item.productionId !== input.productionId || item.code !== input.code) throw new UserError("This pickup no longer exists.");
    if (item.status === "in_step") continue;
    if (item.status === "needs_verdict") throw new UserError(`${item.lineId} still needs a verdict.`);
    if (item.jiraIssueKey && !item.jiraMissing && !(await deps.jira.close(item.jiraIssueKey))) notClosed.push(item.jiraIssueKey);
    await finish(deps, item);
  }
  return { notClosed };
}

export async function viewSync(deps: Deps, productionId: string): Promise<SyncView> {
  await readJira(deps, productionId);
  const [production, changeSets, items, lines] = await Promise.all([
    getProduction(deps, productionId),
    deps.store.list("change_sets", { productionId }),
    deps.store.list("pickup_items", { productionId }),
    allLines(deps, productionId),
  ]);
  return {
    changeSets: changeSets.map(({ id, number }) => ({ id, number })),
    matrix: syncMatrix(production.languages, changeSets, lines, items),
  };
}

export function syncHeadline(inStep: number, total: number): string {
  return inStep === total
    ? `All ${total} languages are back in step with the master.`
    : `${inStep} of ${total} languages are back in step with the master.`;
}

export function cellText(cell: SyncCell): string {
  switch (cell.state) {
    case "awaiting": return `Awaiting verdicts (${cell.count})`;
    case "with_studio": return `With studio (${cell.count})`;
    case "in_step": return "In step";
    default: return "Not affected";
  }
}

export function syncTable(production: Production, view: SyncView): { headers: string[]; rows: string[][] } {
  return {
    headers: ["Language", ...view.changeSets.map((set) => changeSetName(set.number)), "Retake cost"],
    rows: view.matrix.rows.map((row) => [
      production.languages.find((language) => language.code === row.code)?.name ?? row.code,
      ...row.cells.map(cellText),
      row.cost ? `${row.cost.currency} ${row.cost.amount}` : "",
    ]),
  };
}

export async function writeSyncReport(deps: Deps, productionId: string): Promise<Result<"writeSyncReport">> {
  const view = await viewSync(deps, productionId);
  const production = await getProduction(deps, productionId);
  if (!production.confluence) throw new UserError("Choose a Confluence space in settings first.");
  const { headers, rows } = syncTable(production, view);
  const at = deps.now();
  const page = await deps.confluence.createPage({
    spaceId: production.confluence.spaceId,
    parentId: production.productionPageId ?? production.confluence.parentPageId,
    title: `${production.name}: sync report, ${at.slice(0, 19).replace("T", " ")} UTC`,
    body: reportBody(
      syncHeadline(view.matrix.inStep, production.languages.length), headers, rows,
      `Retake cost: ${view.matrix.spent.map((total) => `${total.currency} ${total.amount}`).join(", ") || "none"}`),
  });
  await deps.store.put("ledger", [{
    id: `${productionId}.confluence_page.${page.id}`, productionId, kind: "confluence_page", externalId: page.id,
  }]);
  return { url: page.url };
}

export async function viewAgentRecord(deps: Deps, productionId: string): Promise<AgentRecord> {
  const [proposals, items] = await Promise.all([
    deps.store.list("proposals", { productionId }),
    deps.store.list("pickup_items", { productionId }),
  ]);
  const made = proposals.filter((proposal) => proposal.source === "agent");
  const countOf = (outcome: string): number => made.filter((proposal) => proposal.outcome === outcome).length;
  return {
    made: made.length, pending: countOf("pending"), approved: countOf("approved"), edited: countOf("edited"),
    overruled: countOf("overruled"), refusedForLength: made.filter((proposal) => proposal.fit === "too_long").length,
    disagreements: made
      .filter((proposal) => proposal.outcome === "edited" || proposal.outcome === "overruled")
      .map((proposal) => {
        const item = items.find((entry) => entry.id === proposal.pickupItemId);
        return { proposal, finalVerdict: item?.verdict ?? null, finalText: item?.approvedText ?? null };
      }),
  };
}
