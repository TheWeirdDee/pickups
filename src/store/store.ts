import type {
  ChangeSet, Draft, EditLogEntry, LedgerEntry, MasterLine, PickupItem, Production, Proposal,
} from "../core/types";

export interface StagedPart {
  id: string;
  productionId: string;
  part: number;
  body: string;
}

export interface Collections {
  productions: Production;
  master_lines: MasterLine;
  change_sets: ChangeSet;
  pickup_items: PickupItem;
  proposals: Proposal;
  ledger: LedgerEntry;
  drafts: Draft;
  edit_log: EditLogEntry;
  staged: StagedPart;
}

export type CollectionName = keyof Collections;

export const COLLECTIONS: readonly CollectionName[] = [
  "productions", "master_lines", "change_sets", "pickup_items", "proposals", "ledger", "drafts", "edit_log", "staged",
];

/** A stored document plus the revision used to detect edit conflicts. */
export type Stored<T> = T & { rev: number };

export interface Filter {
  productionId?: string;
  /** Change set for pickup items and proposals. */
  parentId?: string;
  offset?: number;
  limit?: number;
}

export interface Store {
  get<N extends CollectionName>(name: N, id: string): Promise<Stored<Collections[N]> | null>;
  list<N extends CollectionName>(name: N, filter: Filter): Promise<Stored<Collections[N]>[]>;
  count(name: CollectionName, productionId: string): Promise<number>;
  put<N extends CollectionName>(name: N, documents: readonly Collections[N][]): Promise<void>;
  /** Saves only when the stored revision still equals `rev`. */
  swap<N extends CollectionName>(name: N, document: Collections[N], rev: number): Promise<boolean>;
  remove(name: CollectionName, ids: readonly string[]): Promise<void>;
  removeProduction(name: CollectionName, productionId: string): Promise<void>;
}

export interface RowKeys {
  productionId: string;
  parentId: string;
  sort: number;
}

/** Index columns kept beside each document. */
export function keysOf<N extends CollectionName>(name: N, document: Collections[N]): RowKeys {
  const fields: Partial<Record<string, unknown>> = { ...document };
  const text = (key: string): string => (typeof fields[key] === "string" ? fields[key] : "");
  const number = (key: string): number => (typeof fields[key] === "number" ? fields[key] : 0);
  const sort: Partial<Record<CollectionName, string>> = { master_lines: "position", change_sets: "number", staged: "part" };
  return {
    productionId: name === "productions" ? document.id : text("productionId"),
    parentId: text("changeSetId"),
    sort: number(sort[name] ?? ""),
  };
}

export function withoutRev<T extends object>(document: T): T {
  if (!("rev" in document)) return document;
  const copy = { ...document };
  delete copy.rev;
  return copy;
}
