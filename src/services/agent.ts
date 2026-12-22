import type { PickupItem, Production, Verdict } from "../core/types";
import type { Deps } from "./deps";
import { changeSetCost } from "../core/cost";
import { checkFit, speakingRate } from "../core/fit";
import { isOpen } from "../core/pinning";
import { languageInStep } from "../core/sync";
import { allLines, changeSetName, getProduction, languageOf } from "./deps";
import { latestProposals } from "./review";

/** Lines handed to the agent per turn. */
export const REVIEW_BATCH = 10;

type Reply = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function overview(deps: Deps, production: Production): Promise<Reply> {
  const [changeSets, items, lines] = await Promise.all([
    deps.store.list("change_sets", { productionId: production.id }),
    deps.store.list("pickup_items", { productionId: production.id }),
    allLines(deps, production.id),
  ]);
  const money = (totals: { currency: string; amount: string }[]): string[] => totals.map((total) => `${total.currency} ${total.amount}`);
  return {
    production: production.name,
    languages: production.languages.map((language) => ({
      language: language.name, code: language.code,
      behindMaster: !languageInStep(language.code, lines, items),
      openPickups: items.filter((item) => item.code === language.code && isOpen(item)).length,
    })),
    changeSets: changeSets.map((set) => {
      const own = items.filter((item) => item.changeSetId === set.id);
      const cost = changeSetCost(own, production.languages);
      return {
        changeSetId: set.id, name: changeSetName(set.number), linesChanged: set.changes.length,
        costIfEverythingIsReRecorded: money(cost.everything.totals), confirmedCost: money(cost.confirmed.totals),
        savedByReview: money(cost.saved), awaitingVerdict: own.filter((item) => item.status === "needs_verdict" && isOpen(item)).length,
      };
    }),
  };
}

/** Action: the lines waiting for a proposal, or an overview when no language is named. */
export async function pickupQueue(deps: Deps, inputs: Record<string, unknown>): Promise<Reply> {
  const wanted = text(inputs.changeSetId);
  const language = text(inputs.language).toLowerCase();
  const productions = (await deps.store.list("productions", {})).filter((production) => production.ready);
  const name = /CS-\d+$/i.exec(wanted)?.[0].toUpperCase();
  const exact = productions.filter((production) => name && wanted.toLowerCase() === `${production.id}-${name}`.toLowerCase());
  const candidates = exact.length > 0 ? exact : productions;

  if (language === "") {
    if (wanted !== "" && exact.length === 0 && !name) return { error: "No change set has that name." };
    return { productions: await Promise.all(candidates.map((production) => overview(deps, production))) };
  }
  const matches: { production: Production; items: PickupItem[]; changeSetId: string }[] = [];
  for (const production of candidates) {
    const config = production.languages.find((entry) => entry.code === language || entry.name.toLowerCase() === language);
    if (!config) continue;
    const [items, proposals] = await Promise.all([
      deps.store.list("pickup_items", { productionId: production.id }),
      deps.store.list("proposals", { productionId: production.id }),
    ]);
    const latest = latestProposals(proposals);
    const waiting = items.filter((item) =>
      item.code === config.code && item.status === "needs_verdict" && isOpen(item) && !latest.has(item.id) &&
      (!name || item.changeSetId.endsWith(`-${name}`)));
    for (const changeSetId of new Set(waiting.map((item) => item.changeSetId))) {
      matches.push({ production, changeSetId, items: waiting.filter((item) => item.changeSetId === changeSetId) });
    }
  }
  if (matches.length === 0) return { items: [], remaining: 0, message: "No lines are waiting for a proposal in that language." };
  if (matches.length > 1) {
    return {
      message: "More than one change set is waiting. Ask which one to review.",
      choices: matches.map((match) => ({ changeSetId: match.changeSetId, production: match.production.name, waiting: match.items.length })),
    };
  }
  const [match] = matches;
  if (!match) return { items: [], remaining: 0 };
  return {
    changeSetId: match.changeSetId, production: match.production.name,
    items: match.items.slice(0, REVIEW_BATCH).map((item) => ({ pickupItemId: item.id, lineId: item.lineId, speaker: item.speaker })),
    remaining: Math.max(0, match.items.length - REVIEW_BATCH),
  };
}

/** Action: everything needed to judge one line in one language. */
export async function lineContext(deps: Deps, inputs: Record<string, unknown>): Promise<Reply> {
  const item = await deps.store.get("pickup_items", text(inputs.pickupItemId));
  if (!item) return { error: "No pickup has that ID. Use a pickupItemId from get-pickup-queue." };
  const production = await getProduction(deps, item.productionId);
  const lines = await allLines(deps, item.productionId);
  const index = lines.findIndex((line) => line.id === item.masterLineId);
  const language = languageOf(production, item.code);
  const rate = speakingRate(language.charactersPerSecond, lines, item.code);
  const current = lines[index]?.languages[item.code]?.text ?? "";
  const around = (offset: number): Reply | null => {
    const line = lines[index + offset];
    return line ? { speaker: line.speaker, master: line.text, translation: line.languages[item.code]?.text ?? "" } : null;
  };
  const { estimate } = checkFit(current, item.limit, rate);
  const maxCharacters = rate !== null && item.limit !== null ? Math.floor(Number(rate) * Number(item.limit)) : null;
  return {
    pickupItemId: item.id, lineId: item.lineId, language: language.name, speaker: item.speaker, note: item.notes,
    masterBefore: item.before, masterAfter: item.after, alreadyRecorded: item.wasRecorded,
    recordedTranslation: current, durationLimitSeconds: item.limit, recordedEstimateSeconds: estimate,
    maximumDraftCharacters: maxCharacters, previousLine: around(-1), nextLine: around(1),
  };
}

const VERDICTS: readonly Verdict[] = ["re_record", "no_change"];

/** Action: stores a proposal. It never touches the pickup's state, so it cannot approve anything. */
export async function proposeVerdict(deps: Deps, inputs: Record<string, unknown>): Promise<Reply> {
  const verdict = VERDICTS.find((entry) => entry === text(inputs.verdict));
  const reason = text(inputs.reason);
  const draft = text(inputs.draftText);
  if (!verdict) return { stored: false, error: "verdict must be re_record or no_change." };
  if (reason === "" || reason.length > 500) return { stored: false, error: "reason must be one plain sentence, up to 500 characters." };
  if (verdict === "re_record" && draft === "") return { stored: false, error: "draftText is required for re_record." };
  if (draft.length > 5000) return { stored: false, error: "draftText is too long." };
  const item = await deps.store.get("pickup_items", text(inputs.pickupItemId));
  if (!item) return { stored: false, error: "No pickup has that ID. Use a pickupItemId from get-pickup-queue." };
  if (item.status !== "needs_verdict" || item.carriedInto) return { stored: false, error: "This line no longer needs a proposal." };
  const production = await getProduction(deps, item.productionId);
  const rate = speakingRate(languageOf(production, item.code).charactersPerSecond, await allLines(deps, item.productionId), item.code);
  const { estimate, fit } = verdict === "re_record" ? checkFit(draft, item.limit, rate) : { estimate: null, fit: "unknown" as const };
  await deps.store.put("proposals", [{
    id: `${item.id}.${deps.newId()}`, productionId: item.productionId, changeSetId: item.changeSetId, pickupItemId: item.id,
    lineId: item.lineId, code: item.code, source: "agent", verdict, reason, draft: verdict === "re_record" ? draft : null,
    estimate, fit, outcome: "pending", reviewer: null, reviewerReason: null, createdAt: deps.now(),
  }]);
  return {
    stored: true, lineId: item.lineId, verdict, fit, estimateSeconds: estimate, durationLimitSeconds: item.limit,
    next: fit === "too_long" ? "The draft is over the duration limit. Propose a shorter draft for this line once." : "Waiting for a person to approve it in Pickups.",
  };
}
