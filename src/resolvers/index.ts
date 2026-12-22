import type { Api, ApiName, Payload, Result } from "../shared/api";
import type { Deps } from "../services/deps";
import * as productions from "../services/productions";
import * as lines from "../services/lines";
import * as review from "../services/review";
import * as send from "../services/send";
import * as studio from "../services/studio";
import { loadPractice } from "../practice/load";

type Handlers = { [N in ApiName]: (deps: Deps, payload: Payload<N>) => Promise<Result<N>> };

/** One typed handler per call in the shared contract. */
export const handlers: Handlers = {
  listProductions: (deps) => productions.listProductions(deps),
  loadPractice: (deps) => loadPractice(deps),
  createProduction: productions.createProduction,
  addLines: productions.addLines,
  getProduction: (deps, { productionId }) => productions.viewProduction(deps, productionId),
  getLines: lines.getLines,
  saveMasterCell: lines.saveMasterCell,
  saveLanguageText: lines.saveLanguageText,
  setRecorded: lines.setRecorded,
  lockMaster: (deps, { productionId }) => productions.lockMaster(deps, productionId),
  unlockMaster: (deps, { productionId }) => productions.unlockMaster(deps, productionId),
  saveEdits: lines.saveEdits,
  saveDraft: lines.saveDraft,
  stagePart: lines.stagePart,
  saveImport: lines.saveImport,
  getChangeSet: (deps, { changeSetId }) => review.viewChangeSet(deps, changeSetId),
  decide: review.decide,
  approveFitting: review.approveFitting,
  sendStep: send.sendStep,
  finishSend: send.finishSend,
  getLanguage: studio.viewLanguage,
  markRecorded: studio.markRecorded,
  recreateSubtask: (deps, { itemId }) => send.recreateSubtask(deps, itemId),
  getSync: (deps, { productionId }) => studio.viewSync(deps, productionId),
  writeSyncReport: (deps, { productionId }) => studio.writeSyncReport(deps, productionId),
  getAgentRecord: (deps, { productionId }) => studio.viewAgentRecord(deps, productionId),
  saveRates: productions.saveRates,
  saveRouting: productions.saveRouting,
  saveSettings: productions.saveSettings,
  saveLayout: productions.saveLayout,
  addLanguage: productions.addLanguage,
  removeStep: (deps, { productionId }) => productions.removeStep(deps, productionId),
  findProjects: async (deps, { query }) => ({ projects: await deps.jira.findProjects(query) }),
  findSpaces: async (deps, { query }) => ({ spaces: await deps.confluence.findSpaces(query) }),
  findPages: async (deps, { spaceId, query }) => ({ pages: await deps.confluence.findPages(spaceId, query) }),
  findPeople: async (deps, { query }) => ({ people: await deps.jira.findPeople(query) }),
  findTeams: (deps) => deps.graph.teams(),
};

export const callNames = Object.keys(handlers).filter((name): name is ApiName => name in handlers);

export type Wire<T> = { ok: true; value: T } | { ok: false; message: string; expected: boolean };

export async function run<N extends ApiName>(name: N, deps: Deps, payload: Api[N]["payload"]): Promise<Wire<Result<N>>> {
  return { ok: true, value: await handlers[name](deps, payload) };
}
