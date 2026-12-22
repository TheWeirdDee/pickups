export type Verdict = "re_record" | "no_change";
export type PickupStatus = "needs_verdict" | "approved" | "sent" | "in_step";
export type RoutingSource = "teamwork_graph" | "teams_directory" | "by_hand";
export type ProposalSource = "agent" | "rule" | "sample";
export type ProposalOutcome = "pending" | "approved" | "edited" | "overruled";
export type Fit = "fits" | "too_long" | "unknown";

/** Amounts and seconds travel as decimal strings, never as floats. */
export type Decimal = string;

export interface Actor {
  id: string;
  name: string;
}

export type ColumnRole =
  | { kind: "line_id" }
  | { kind: "speaker" }
  | { kind: "master" }
  | { kind: "limit" }
  | { kind: "notes" }
  | { kind: "language_text"; code: string }
  | { kind: "language_recorded"; code: string }
  | { kind: "keep" };

export interface LayoutColumn {
  /** Zero-based position in the source sheet. */
  index: number;
  header: string;
  width: number | null;
  role: ColumnRole;
}

export interface HeaderCell {
  column: number;
  text: string;
  style: string | null;
}

export interface HeaderRow {
  height: number | null;
  cells: HeaderCell[];
}

export interface SheetLayout {
  sheetName: string;
  /** Zero-based row holding the column headers. Rows above it are kept as they are. */
  headerRow: number;
  headerRows: HeaderRow[];
  merges: string[];
  rightToLeft: boolean;
  columns: LayoutColumn[];
  /** True when Pickups added the Line ID column itself. */
  addedLineId: boolean;
}

export interface LanguageLine {
  masterLineId: string;
  code: string;
  text: string;
  recorded: boolean;
  pinnedVersion: number | null;
  updatedBy?: string;
  updatedAt?: string;
}

export interface MasterSnapshot {
  version: number;
  speaker: string;
  text: string;
  limit: Decimal | null;
}

export interface MasterLine {
  id: string;
  productionId: string;
  lineId: string;
  position: number;
  speaker: string;
  text: string;
  limit: Decimal | null;
  notes: string;
  version: number;
  removed: boolean;
  /** Text of columns marked "Keep as is", by column index. */
  kept: Record<string, string>;
  history: MasterSnapshot[];
  languages: Record<string, LanguageLine>;
}

export interface Rate {
  currency: string;
  perLine: Decimal;
  sessionMinimum: Decimal;
  perWord: Decimal;
}

export interface TeamRef {
  id: string;
  name: string;
}

export interface LanguageConfig {
  code: string;
  name: string;
  team: TeamRef | null;
  lead: Actor | null;
  reviewers: Actor[];
  routingSource: RoutingSource;
  charactersPerSecond: Decimal | null;
  rate: Rate | null;
}

export interface JiraTarget {
  projectId: string;
  projectKey: string;
  projectName: string;
  subtaskTypeId: string | null;
  parentTypeId: string;
}

export interface ConfluenceTarget {
  spaceId: string;
  spaceKey: string;
  spaceName: string;
  parentPageId: string | null;
  parentPageTitle: string | null;
}

export interface Production {
  id: string;
  name: string;
  practice: boolean;
  /** False while an import is still sending its rows. */
  ready: boolean;
  createdAt: string;
  createdBy: Actor;
  lock: { by: Actor; at: string } | null;
  languages: LanguageConfig[];
  layout: SheetLayout;
  budget: { amount: Decimal; currency: string } | null;
  jira: JiraTarget | null;
  confluence: ConfluenceTarget | null;
  productionPageId: string | null;
  nextChangeSet: number;
  nextLine: number;
  /** The master save in progress. `parts` is set once its journal is complete. */
  saving?: { token: string; at: string; parts: number } | null;
  /** Line the practice production points people to first. */
  highlightLineId: string | null;
}

export interface LineChange {
  id: string;
  kind: "edited" | "added" | "removed";
  masterLineId: string;
  lineId: string;
  speakerBefore: string;
  speakerAfter: string;
  before: string;
  after: string;
  limitBefore: Decimal | null;
  limitAfter: Decimal | null;
  notes: string;
  fromVersion: number;
  toVersion: number;
  recordedIn: number;
}

export interface LanguageSend {
  parentKey: string | null;
  pageId: string | null;
  pageUrl: string | null;
  spreadsheetAttached: boolean;
  finishedAt: string | null;
  /** The send step in progress, so two people never create the same Jira work. */
  claim?: { token: string; at: string } | null;
}

export interface ChangeSet {
  id: string;
  productionId: string;
  number: number;
  createdAt: string;
  createdBy: Actor;
  source: "edit" | "import";
  changes: LineChange[];
  sends: Record<string, LanguageSend>;
}

export interface PickupItem {
  id: string;
  productionId: string;
  changeSetId: string;
  masterLineId: string;
  lineId: string;
  code: string;
  status: PickupStatus;
  /** True when the language had recorded this line when the change was saved. */
  wasRecorded: boolean;
  speaker: string;
  before: string;
  after: string;
  limit: Decimal | null;
  notes: string;
  fromVersion: number;
  toVersion: number;
  verdict: Verdict | null;
  approvedText: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  overruleReason: string | null;
  jiraIssueKey: string | null;
  jiraMissing: boolean;
  /** False while a separate task still needs its link to the parent. */
  jiraLinked?: boolean;
  /** Set when a later change set covers the same line before this one was sent. */
  carriedInto: string | null;
}

export interface Proposal {
  id: string;
  productionId: string;
  changeSetId: string;
  pickupItemId: string;
  lineId: string;
  code: string;
  source: ProposalSource;
  verdict: Verdict;
  reason: string;
  draft: string | null;
  estimate: Decimal | null;
  fit: Fit;
  outcome: ProposalOutcome;
  reviewer: string | null;
  reviewerReason: string | null;
  createdAt: string;
}

/** Every Jira and Confluence item a production created, so practice removal can delete them. */
export interface LedgerEntry {
  id: string;
  productionId: string;
  kind: "jira_parent" | "jira_subtask" | "confluence_page";
  externalId: string;
}

export interface EditLogEntry {
  id: string;
  productionId: string;
  masterLineId: string;
  code: string;
  field: "text" | "recorded";
  value: string;
  by: Actor;
  at: string;
}

/** Edits a producer has set aside to save together. */
export interface DraftEdit {
  masterLineId: string;
  rev: number;
  speaker: string;
  text: string;
  limit: Decimal | null;
  notes: string;
}

export interface Draft {
  id: string;
  productionId: string;
  edits: DraftEdit[];
}
