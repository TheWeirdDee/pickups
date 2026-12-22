import type { CollectionName, Collections, Filter, Store, Stored } from "./store";
import { COLLECTIONS, keysOf, withoutRev } from "./store";

type Tables = { [N in CollectionName]: Map<string, Stored<Collections[N]>> };

function emptyTables(): Tables {
  return {
    productions: new Map(), master_lines: new Map(), change_sets: new Map(), pickup_items: new Map(),
    proposals: new Map(), ledger: new Map(), drafts: new Map(), edit_log: new Map(), staged: new Map(),
  };
}

/** In-memory store with the same behaviour as the SQL one, for tests and the local harness. */
export class MemoryStore implements Store {
  private readonly tables = emptyTables();

  async get<N extends CollectionName>(name: N, id: string): Promise<Stored<Collections[N]> | null> {
    const found = this.tables[name].get(id);
    return found ? structuredClone(found) : null;
  }

  async list<N extends CollectionName>(name: N, filter: Filter): Promise<Stored<Collections[N]>[]> {
    const rows = [...this.tables[name].values()]
      .map((document) => ({ document, keys: keysOf(name, document) }))
      .filter(({ keys }) =>
        (filter.productionId === undefined || keys.productionId === filter.productionId) &&
        (filter.parentId === undefined || keys.parentId === filter.parentId))
      .sort((a, b) => a.keys.sort - b.keys.sort || (a.document.id < b.document.id ? -1 : 1))
      .map(({ document }) => document);
    const from = filter.offset ?? 0;
    return structuredClone(rows.slice(from, filter.limit === undefined ? undefined : from + filter.limit));
  }

  async count(name: CollectionName, productionId: string): Promise<number> {
    return (await this.list(name, { productionId })).length;
  }

  async put<N extends CollectionName>(name: N, documents: readonly Collections[N][]): Promise<void> {
    const table = this.tables[name];
    for (const document of documents) {
      table.set(document.id, { ...structuredClone(withoutRev(document)), rev: (table.get(document.id)?.rev ?? 0) + 1 });
    }
  }

  async swap<N extends CollectionName>(name: N, document: Collections[N], rev: number): Promise<boolean> {
    if (this.tables[name].get(document.id)?.rev !== rev) return false;
    await this.put(name, [document]);
    return true;
  }

  async remove(name: CollectionName, ids: readonly string[]): Promise<void> {
    for (const id of ids) this.tables[name].delete(id);
  }

  async removeProduction(name: CollectionName, productionId: string): Promise<void> {
    await this.remove(name, (await this.list(name, { productionId })).map((document) => document.id));
  }

  size(): number {
    return COLLECTIONS.reduce((sum, name) => sum + this.tables[name].size, 0);
  }
}
