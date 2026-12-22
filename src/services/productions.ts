import type { LanguageConfig, Production } from "../core/types";
import type { ChangeSetSummary, Payload, ProductionSummary, ProductionView, Result } from "../shared/api";
import type { Deps } from "./deps";
import { recoverSave, withMaster } from "./commit";
import { changeSetCost } from "../core/cost";
import { isDecimal, toScaled } from "../core/decimal";
import { newLine } from "../core/changes";
import { isOpen, pinAll } from "../core/pinning";
import { syncMatrix } from "../core/sync";
import { COLLECTIONS } from "../store/store";
import { UserError, allLines, changeProduction, getProduction } from "./deps";

export function newLanguage(code: string, name: string): LanguageConfig {
  return { code, name, team: null, lead: null, reviewers: [], routingSource: "by_hand", charactersPerSecond: null, rate: null };
}

export async function listProductions(deps: Deps): Promise<Result<"listProductions">> {
  const productions = (await deps.store.list("productions", {})).filter((production) => production.ready);
  const summaries = await Promise.all(productions.map(async (production): Promise<ProductionSummary> => {
    const [lines, changeSets, items] = await Promise.all([
      allLines(deps, production.id),
      deps.store.list("change_sets", { productionId: production.id }),
      deps.store.list("pickup_items", { productionId: production.id }),
    ]);
    const matrix = syncMatrix(production.languages, changeSets, lines, items);
    return {
      id: production.id,
      name: production.name,
      practice: production.practice,
      languages: production.languages.length,
      lines: lines.filter((line) => !line.removed).length,
      locked: production.lock !== null,
      openPickups: items.filter(isOpen).length,
      cost: matrix.spent,
      languagesInStep: matrix.inStep,
    };
  }));
  return { productions: summaries.sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function createProduction(deps: Deps, input: Payload<"createProduction">): Promise<Result<"createProduction">> {
  const name = input.name.trim();
  if (name === "") throw new UserError("Give the production a name.");
  if (!input.layout.columns.some((column) => column.role.kind === "master")) {
    throw new UserError("Choose which column holds the master text.");
  }
  const id = deps.newId();
  const production: Production = {
    id, name, practice: false, ready: false, createdAt: deps.now(), createdBy: await deps.jira.me(), lock: null,
    languages: input.languages.map((language) => newLanguage(language.code, language.name)),
    layout: input.layout, budget: null, jira: null, confluence: null, productionPageId: null,
    nextChangeSet: 1, nextLine: 1, highlightLineId: null,
  };
  await deps.store.put("productions", [production]);
  return { productionId: id };
}

export async function addLines(deps: Deps, input: Payload<"addLines">): Promise<Result<"addLines">> {
  const production = await getProduction(deps, input.productionId);
  if (production.ready) throw new UserError("This production has already been imported.");
  // IDs come from the position, so sending a chunk again overwrites it instead of repeating it.
  await deps.store.put("master_lines", input.rows.map((row, index) => {
    const position = input.startPosition + index;
    return newLine({
      id: `${production.id}-${position + 1}`, productionId: production.id, lineId: row.lineId ?? `L-${position + 1}`, position,
      edit: { speaker: row.speaker, text: row.text, limit: row.limit, notes: row.notes },
      kept: row.kept, languages: row.languages, pinned: false,
    });
  }));
  if (input.last) {
    const nextLine = input.startPosition + input.rows.length + 1;
    await changeProduction(deps, production.id, (current) => ({ ...current, ready: true, nextLine }));
  }
  return { ok: true };
}

export async function viewProduction(deps: Deps, productionId: string): Promise<ProductionView> {
  await recoverSave(deps, productionId);
  const production = await getProduction(deps, productionId);
  const [changeSets, items, draft, ledger] = await Promise.all([
    deps.store.list("change_sets", { productionId }),
    deps.store.list("pickup_items", { productionId }),
    deps.store.get("drafts", `${productionId}.${deps.accountId}`),
    deps.store.list("ledger", { productionId }),
  ]);
  const summaries = changeSets.map((set): ChangeSetSummary => {
    const own = items.filter((item) => item.changeSetId === set.id);
    return {
      id: set.id, number: set.number, createdAt: set.createdAt, createdBy: set.createdBy,
      lines: set.changes.length, languageLines: own.length, open: own.filter(isOpen).length,
      cost: changeSetCost(own, production.languages),
    };
  });
  const countOf = (kind: string): number => ledger.filter((entry) => entry.kind === kind).length;
  return {
    production, changeSets: summaries.reverse(), draft,
    externalItems: { parents: countOf("jira_parent"), subtasks: countOf("jira_subtask"), pages: countOf("confluence_page") },
  };
}

export async function lockMaster(deps: Deps, productionId: string): Promise<Result<"lockMaster">> {
  await withMaster(deps, productionId, async () => {
    const lines = await allLines(deps, productionId);
    await deps.store.put("master_lines", lines.map(pinAll));
    const lock = { by: await deps.jira.me(), at: deps.now() };
    await changeProduction(deps, productionId, (current) => ({ ...current, lock: current.lock ?? lock }));
  });
  return { ok: true };
}

export async function unlockMaster(deps: Deps, productionId: string): Promise<Result<"unlockMaster">> {
  await withMaster(deps, productionId, () => changeProduction(deps, productionId, (current) => ({ ...current, lock: null })));
  return { ok: true };
}

function checkDecimal(value: string | null, label: string): void {
  if (value !== null && !isDecimal(value)) throw new UserError(`${label} must be a number, such as 12.50.`);
}

export async function saveRates(deps: Deps, input: Payload<"saveRates">): Promise<Result<"saveRates">> {
  for (const rate of Object.values(input.rates)) {
    if (!rate) continue;
    if (!/^[A-Z]{3}$/.test(rate.currency)) throw new UserError("Currency must be a three-letter code, such as EUR.");
    checkDecimal(rate.perLine, "Fee per line");
    checkDecimal(rate.sessionMinimum, "Session minimum");
    checkDecimal(rate.perWord, "Fee per word");
  }
  await changeProduction(deps, input.productionId, (current) => ({
    ...current,
    languages: current.languages.map((language) => {
      const rate = input.rates[language.code];
      return rate === undefined ? language : { ...language, rate };
    }),
  }));
  return { ok: true };
}

export async function saveRouting(deps: Deps, input: Payload<"saveRouting">): Promise<Result<"saveRouting">> {
  await changeProduction(deps, input.productionId, (current) => ({
    ...current,
    languages: current.languages.map((language) => {
      const routing = input.routing.find((entry) => entry.code === language.code);
      return routing ? { ...language, ...routing } : language;
    }),
  }));
  return { ok: true };
}

export async function saveSettings(deps: Deps, input: Payload<"saveSettings">): Promise<Result<"saveSettings">> {
  const { settings } = input;
  const name = settings.name.trim();
  if (name === "") throw new UserError("Give the production a name.");
  if (settings.budget) {
    checkDecimal(settings.budget.amount, "Retake budget");
    if (!/^[A-Z]{3}$/.test(settings.budget.currency)) throw new UserError("Currency must be a three-letter code, such as EUR.");
  }
  for (const rate of Object.values(settings.rates)) {
    checkDecimal(rate, "Speaking rate");
    if (rate !== null && toScaled(rate) === 0n) throw new UserError("Speaking rate must be more than zero.");
  }
  await changeProduction(deps, input.productionId, (current) => ({
    ...current,
    name,
    jira: settings.jira,
    confluence: settings.confluence,
    productionPageId: current.confluence?.spaceId === settings.confluence?.spaceId ? current.productionPageId : null,
    budget: settings.budget,
    languages: current.languages.map((language) => {
      const rate = settings.rates[language.code];
      return rate === undefined ? language : { ...language, charactersPerSecond: rate };
    }),
  }));
  return { ok: true };
}

export async function saveLayout(deps: Deps, input: Payload<"saveLayout">): Promise<Result<"saveLayout">> {
  if (!input.layout.columns.some((column) => column.role.kind === "master")) {
    throw new UserError("Choose which column holds the master text.");
  }
  await changeProduction(deps, input.productionId, (current) => ({ ...current, layout: input.layout }));
  return { ok: true };
}

export async function addLanguage(deps: Deps, input: Payload<"addLanguage">): Promise<Result<"addLanguage">> {
  const name = input.name.trim();
  const code = input.code.trim().toLowerCase();
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(code) || name === "") throw new UserError("Enter a language name and a code, such as fr.");
  await changeProduction(deps, input.productionId, (current) => {
    if (current.languages.some((language) => language.code === code)) throw new UserError(`${name} is already in this production.`);
    const next = Math.max(-1, ...current.layout.columns.map((column) => column.index)) + 1;
    return {
      ...current,
      languages: [...current.languages, newLanguage(code, name)],
      layout: {
        ...current.layout,
        columns: [...current.layout.columns, { index: next, header: name, width: 40, role: { kind: "language_text", code } }],
      },
    };
  });
  return { ok: true };
}

const REMOVALS_PER_STEP = 8;

/**
 * Removes a production. For the practice production it first deletes the Jira and Confluence
 * items it created, a few per call so no call runs long.
 */
export async function removeStep(deps: Deps, productionId: string): Promise<Result<"removeStep">> {
  const production = await getProduction(deps, productionId);
  if (production.practice) {
    const ledger = await deps.store.list("ledger", { productionId });
    const order = { jira_subtask: 0, jira_parent: 1, confluence_page: 2 };
    ledger.sort((a, b) => order[a.kind] - order[b.kind]);
    const batch = ledger.slice(0, REMOVALS_PER_STEP);
    for (const entry of batch) {
      if (entry.kind === "confluence_page") await deps.confluence.remove(entry.externalId);
      else await deps.jira.remove(entry.externalId);
      await deps.store.remove("ledger", [entry.id]);
    }
    if (ledger.length > batch.length) return { done: false, remaining: ledger.length - batch.length };
  }
  for (const name of COLLECTIONS) if (name !== "productions") await deps.store.removeProduction(name, productionId);
  await deps.store.remove("productions", [productionId]);
  return { done: true, remaining: 0 };
}

