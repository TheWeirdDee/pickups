import type { MasterLine, PickupItem, Production, Proposal, Verdict } from "../core/types";
import type { ChangeSetView, Decision, Payload, Result, ReviewItem } from "../shared/api";
import type { Deps } from "./deps";
import type { Stored } from "../store/store";
import { checkFit, speakingRate } from "../core/fit";
import { advancePin, withLanguage } from "../core/pinning";
import { UserError, allLines, changeLine, getProduction, languageOf } from "./deps";

export function latestProposals(proposals: readonly Proposal[]): Map<string, Proposal> {
  const latest = new Map<string, Proposal>();
  for (const proposal of proposals) {
    const current = latest.get(proposal.pickupItemId);
    if (!current || proposal.createdAt >= current.createdAt) latest.set(proposal.pickupItemId, proposal);
  }
  return latest;
}

export function mayReview(production: Production, code: string, accountId: string): boolean {
  const reviewers = production.languages.find((language) => language.code === code)?.reviewers ?? [];
  return reviewers.length === 0 || reviewers.some((reviewer) => reviewer.id === accountId);
}

export function reviewItems(items: readonly PickupItem[], proposals: readonly Proposal[], lines: ReadonlyMap<string, MasterLine>): ReviewItem[] {
  const latest = latestProposals(proposals);
  return items
    .map((item) => ({
      ...item,
      currentText: lines.get(item.masterLineId)?.languages[item.code]?.text ?? "",
      proposal: latest.get(item.id) ?? null,
    }))
    .sort((a, b) => (lines.get(a.masterLineId)?.position ?? 0) - (lines.get(b.masterLineId)?.position ?? 0));
}

export async function viewChangeSet(deps: Deps, changeSetId: string): Promise<ChangeSetView> {
  const changeSet = await deps.store.get("change_sets", changeSetId);
  if (!changeSet) throw new UserError("This change set no longer exists.");
  const [production, items, proposals, lines] = await Promise.all([
    getProduction(deps, changeSet.productionId),
    deps.store.list("pickup_items", { productionId: changeSet.productionId, parentId: changeSetId }),
    deps.store.list("proposals", { productionId: changeSet.productionId, parentId: changeSetId }),
    allLines(deps, changeSet.productionId),
  ]);
  const byCode = production.languages.map((language) => language.code);
  return {
    changeSet,
    items: reviewItems(items, proposals, new Map(lines.map((line) => [line.id, line]))),
    rates: Object.fromEntries(production.languages.map((language) =>
      [language.code, speakingRate(language.charactersPerSecond, lines, language.code)])),
    canReview: Object.fromEntries(byCode.map((code) => [code, mayReview(production, code, deps.accountId)])),
  };
}

/** Moves a language line's pin to match its finished pickups. */
export async function settlePin(deps: Deps, item: PickupItem, change: { text?: string; recorded?: boolean } = {}): Promise<void> {
  const items = (await deps.store.list("pickup_items", { productionId: item.productionId }))
    .filter((entry) => entry.masterLineId === item.masterLineId && entry.code === item.code);
  await changeLine(deps, item.masterLineId, (line) =>
    withLanguage(line, item.code, { ...change, pinnedVersion: advancePin(line.languages[item.code]?.pinnedVersion ?? null, items) }));
}

interface Outcome {
  verdict: Verdict;
  text: string | null;
  proposal: Pick<Proposal, "outcome" | "reviewerReason"> | null;
}

function outcomeOf(decision: Decision, proposal: Proposal | null): Outcome {
  if (decision.how === "by_hand") return { verdict: decision.verdict, text: decision.text, proposal: null };
  if (!proposal) throw new UserError("There is no proposal on this line. Pick a verdict.");
  if (decision.how === "approve") {
    return { verdict: proposal.verdict, text: proposal.draft, proposal: { outcome: "approved", reviewerReason: null } };
  }
  if (decision.how === "edit") {
    const unchanged = decision.text === proposal.draft;
    return { verdict: "re_record", text: decision.text, proposal: { outcome: unchanged ? "approved" : "edited", reviewerReason: null } };
  }
  const reason = decision.reason.trim();
  if (reason === "") throw new UserError("Say briefly why you are overruling the proposal.");
  return {
    verdict: proposal.verdict === "re_record" ? "no_change" : "re_record",
    text: decision.text, proposal: { outcome: "overruled", reviewerReason: reason },
  };
}

interface Review {
  production: Production;
  lines: readonly MasterLine[];
}

/** The only place an approved state is set. Checks the reviewer, the text and the fit first. */
async function applyDecision(deps: Deps, review: Review, item: Stored<PickupItem>, proposal: Stored<Proposal> | null, decision: Decision): Promise<void> {
  const { production, lines } = review;
  if (!mayReview(production, item.code, deps.accountId)) {
    throw new UserError(`Only the listed reviewers can approve ${languageOf(production, item.code).name}.`);
  }
  if (item.carriedInto) throw new UserError("A later change set covers this line. Review it there.");
  if (item.status !== "needs_verdict" && item.status !== "approved") throw new UserError("This pickup has already been sent or finished.");

  const outcome = outcomeOf(decision, proposal);
  const text = outcome.text?.trim() ?? "";
  if (outcome.verdict === "re_record") {
    if (text === "") throw new UserError("Add the new text to re-record.");
    const rate = speakingRate(languageOf(production, item.code).charactersPerSecond, lines, item.code);
    const { estimate, fit } = checkFit(text, item.limit, rate);
    if (fit === "too_long") throw new UserError(`Too long: about ${estimate} s of ${item.limit} s. Shorten the text to approve it.`);
  }
  const by = await deps.jira.me();
  const finished = outcome.verdict === "no_change" || !item.wasRecorded;
  const decided = await deps.store.swap("pickup_items", {
    ...item,
    status: finished ? "in_step" : "approved",
    verdict: outcome.verdict,
    approvedText: outcome.verdict === "re_record" ? text : null,
    decidedBy: deps.accountId, decidedByName: by.name, decidedAt: deps.now(),
    overruleReason: outcome.proposal?.outcome === "overruled" ? outcome.proposal.reviewerReason : null,
  }, item.rev);
  if (!decided) throw new UserError("Someone else just decided this line. Reload to see the verdict.");
  if (proposal && outcome.proposal) await deps.store.put("proposals", [{ ...proposal, ...outcome.proposal, reviewer: by.name }]);
  await settlePin(deps, item, outcome.verdict === "re_record" ? { text } : {});
}

export async function decide(deps: Deps, input: Payload<"decide">): Promise<Result<"decide">> {
  const item = await deps.store.get("pickup_items", input.itemId);
  if (!item) throw new UserError("This pickup no longer exists.");
  const [production, lines, proposals] = await Promise.all([
    getProduction(deps, item.productionId),
    allLines(deps, item.productionId),
    deps.store.list("proposals", { productionId: item.productionId, parentId: item.changeSetId }),
  ]);
  const latest = latestProposals(proposals).get(item.id);
  const proposal = proposals.find((entry) => entry.id === latest?.id) ?? null;
  await applyDecision(deps, { production, lines }, item, proposal, input.decision);
  return { ok: true };
}

/** Approves every open proposal in one language, except drafts that do not fit. */
export async function approveFitting(deps: Deps, input: Payload<"approveFitting">): Promise<Result<"approveFitting">> {
  const changeSet = await deps.store.get("change_sets", input.changeSetId);
  if (!changeSet) throw new UserError("This change set no longer exists.");
  const { productionId } = changeSet;
  const [production, lines, items, proposals] = await Promise.all([
    getProduction(deps, productionId),
    allLines(deps, productionId),
    deps.store.list("pickup_items", { productionId, parentId: changeSet.id }),
    deps.store.list("proposals", { productionId, parentId: changeSet.id }),
  ]);
  const latest = latestProposals(proposals);
  const rate = speakingRate(languageOf(production, input.code).charactersPerSecond, lines, input.code);
  let approved = 0;
  for (const item of items) {
    if (item.code !== input.code || item.status !== "needs_verdict" || item.carriedInto) continue;
    const proposal = proposals.find((entry) => entry.id === latest.get(item.id)?.id);
    if (!proposal) continue;
    if (proposal.verdict === "re_record" && checkFit(proposal.draft ?? "", item.limit, rate).fit === "too_long") continue;
    await applyDecision(deps, { production, lines }, item, proposal, { how: "approve" });
    approved += 1;
  }
  return { approved };
}

