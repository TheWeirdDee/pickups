import type {
  Actor, ChangeSet, ConfluenceTarget, Decimal, Draft, DraftEdit, JiraTarget, LanguageConfig, LanguageSend, MasterLine,
  PickupItem, Production, Proposal, Rate, RoutingSource, SheetLayout, TeamRef, Verdict,
} from "../core/types";
import type { ChangeSetCost, CurrencyTotal } from "../core/cost";
import type { LineEdit } from "../core/changes";
import type { ImportRow } from "../core/matching";
import type { SyncMatrix } from "../core/sync";
import type { Stored } from "../store/store";

export type StoredLine = Stored<MasterLine>;

export interface ProductionSummary {
  id: string;
  name: string;
  practice: boolean;
  languages: number;
  lines: number;
  locked: boolean;
  openPickups: number;
  cost: CurrencyTotal[];
  languagesInStep: number;
}

export interface ChangeSetSummary {
  id: string;
  number: number;
  createdAt: string;
  createdBy: Actor;
  lines: number;
  languageLines: number;
  open: number;
  cost: ChangeSetCost;
}

export interface ProductionView {
  production: Production;
  changeSets: ChangeSetSummary[];
  draft: Draft | null;
  externalItems: { subtasks: number; pages: number; parents: number };
}

export interface OpenPickup {
  masterLineId: string;
  code: string;
  changeSetId: string;
}

export interface LinesPage {
  lines: StoredLine[];
  total: number;
  openPickups: OpenPickup[];
}

export interface ReviewItem extends PickupItem {
  currentText: string;
  proposal: Proposal | null;
}

export interface ChangeSetView {
  changeSet: ChangeSet;
  items: ReviewItem[];
  rates: Record<string, Decimal | null>;
  canReview: Record<string, boolean>;
}

export interface SendProgress {
  total: number;
  created: number;
  done: boolean;
  error: string | null;
  send: LanguageSend;
}

export interface LanguageGroup {
  changeSet: { id: string; number: number };
  items: ReviewItem[];
  send: LanguageSend | null;
}

export interface LanguageView {
  groups: LanguageGroup[];
  inStep: boolean;
}

export interface SyncView {
  changeSets: { id: string; number: number }[];
  matrix: SyncMatrix;
}

export interface AgentRecord {
  made: number;
  pending: number;
  approved: number;
  edited: number;
  overruled: number;
  refusedForLength: number;
  disagreements: { proposal: Proposal; finalVerdict: Verdict | null; finalText: string | null }[];
}

export interface TeamChoice extends TeamRef {
  members: Actor[];
}

export interface TeamsResult {
  source: RoutingSource;
  teams: TeamChoice[];
}

export type SaveResult = { ok: true } | { ok: false; conflict: StoredLine };
export type ChangeSetSaved = { ok: true; changeSetId: string } | { ok: false; conflict: StoredLine };

export type Decision =
  | { how: "approve" }
  | { how: "edit"; text: string }
  | { how: "overrule"; reason: string; text: string | null }
  | { how: "by_hand"; verdict: Verdict; text: string | null };

/** Payload staged in parts and committed by `saveImport`. */
export interface ImportPlan {
  changed: { masterLineId: string; edit: LineEdit; kept: Record<string, string> }[];
  added: { row: ImportRow; position: number }[];
  removed: string[];
  positions: [masterLineId: string, position: number][];
  /** Revision of each existing line when the import was reviewed. */
  revs: Record<string, number>;
}

export interface RoutingInput {
  code: string;
  team: TeamRef | null;
  lead: Actor | null;
  reviewers: Actor[];
  routingSource: RoutingSource;
}

export interface SettingsInput {
  name: string;
  jira: JiraTarget | null;
  confluence: ConfluenceTarget | null;
  budget: { amount: Decimal; currency: string } | null;
  rates: Record<string, Decimal | null>;
}

interface Call<P, R> {
  payload: P;
  result: R;
}
type InProduction<P = unknown> = P & { productionId: string };
type Done = { ok: true };

/** Every call the page can make. The resolver and the page share this one contract. */
export interface Api {
  listProductions: Call<Record<string, never>, { productions: ProductionSummary[] }>;
  loadPractice: Call<Record<string, never>, { productionId: string }>;
  createProduction: Call<{ name: string; layout: SheetLayout; languages: { code: string; name: string }[] }, { productionId: string }>;
  addLines: Call<InProduction<{ rows: ImportRow[]; startPosition: number; last: boolean }>, Done>;
  getProduction: Call<InProduction, ProductionView>;
  getLines: Call<InProduction<{ offset: number; limit: number }>, LinesPage>;
  saveMasterCell: Call<InProduction<{ masterLineId: string; rev: number; edit: LineEdit }>, SaveResult>;
  saveLanguageText: Call<InProduction<{ masterLineId: string; code: string; before: string; text: string }>, SaveResult>;
  setRecorded: Call<InProduction<{ masterLineId: string; code: string; recorded: boolean }>, Done>;
  lockMaster: Call<InProduction, Done>;
  unlockMaster: Call<InProduction, Done>;
  saveEdits: Call<InProduction<{ edits: DraftEdit[] }>, ChangeSetSaved>;
  saveDraft: Call<InProduction<{ edits: DraftEdit[] }>, Done>;
  stagePart: Call<InProduction<{ stageId: string; part: number; body: string }>, Done>;
  saveImport: Call<InProduction<{ stageId: string; parts: number }>, { changeSetId: string | null }>;
  getChangeSet: Call<{ changeSetId: string }, ChangeSetView>;
  decide: Call<{ itemId: string; decision: Decision }, Done>;
  approveFitting: Call<{ changeSetId: string; code: string }, { approved: number }>;
  sendStep: Call<{ changeSetId: string; code: string }, SendProgress>;
  finishSend: Call<{ changeSetId: string; code: string; attached: boolean }, Done>;
  getLanguage: Call<InProduction<{ code: string }>, LanguageView>;
  markRecorded: Call<InProduction<{ code: string; itemIds: string[] }>, { notClosed: string[] }>;
  recreateSubtask: Call<{ itemId: string }, Done>;
  getSync: Call<InProduction, SyncView>;
  writeSyncReport: Call<InProduction, { url: string }>;
  getAgentRecord: Call<InProduction, AgentRecord>;
  saveRates: Call<InProduction<{ rates: Record<string, Rate | null> }>, Done>;
  saveRouting: Call<InProduction<{ routing: RoutingInput[] }>, Done>;
  saveSettings: Call<InProduction<{ settings: SettingsInput }>, Done>;
  saveLayout: Call<InProduction<{ layout: SheetLayout }>, Done>;
  addLanguage: Call<InProduction<{ code: string; name: string }>, Done>;
  removeStep: Call<InProduction, { done: boolean; remaining: number }>;
  findProjects: Call<{ query: string }, { projects: JiraTarget[] }>;
  findSpaces: Call<{ query: string }, { spaces: ConfluenceTarget[] }>;
  findPages: Call<{ spaceId: string; query: string }, { pages: { id: string; title: string }[] }>;
  findPeople: Call<{ query: string }, { people: Actor[] }>;
  findTeams: Call<Record<string, never>, TeamsResult>;
}

export type ApiName = keyof Api;
export type Payload<N extends ApiName> = Api[N]["payload"];
export type Result<N extends ApiName> = Api[N]["result"];
export type { LanguageConfig };
