import { migrationRunner, sql } from "@forge/sql";
import type { UpdateQueryResponse } from "@forge/sql";
import type { CollectionName, Collections, Filter, Store, Stored } from "./store";
import { COLLECTIONS, keysOf, withoutRev } from "./store";

interface Row {
  id: string;
  rev: number;
  body: string;
}

const BATCH_ROWS = 100;

let ready: Promise<void> | null = null;

async function migrate(): Promise<void> {
  for (const name of COLLECTIONS) {
    migrationRunner.enqueue(
      `v001_${name}`,
      `CREATE TABLE IF NOT EXISTS ${name} (
        id VARCHAR(190) NOT NULL PRIMARY KEY,
        production_id VARCHAR(64) NOT NULL,
        parent_id VARCHAR(190) NOT NULL,
        sort_key INT NOT NULL,
        rev INT NOT NULL,
        body MEDIUMTEXT NOT NULL,
        INDEX idx_${name}_production (production_id, sort_key),
        INDEX idx_${name}_parent (parent_id)
      )`,
    );
  }
  await migrationRunner.run();
}

async function prepared(): Promise<void> {
  ready ??= migrate().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  await ready;
}

function parse<T>(row: Row): Stored<T> {
  const document: T = JSON.parse(row.body);
  return { ...document, rev: Number(row.rev) };
}

/** Documents in Forge SQL, one table per collection. Table names come from the fixed list only. */
export class SqlStore implements Store {
  async get<N extends CollectionName>(name: N, id: string): Promise<Stored<Collections[N]> | null> {
    await prepared();
    const result = await sql.prepare<Row>(`SELECT id, rev, body FROM ${name} WHERE id = ?`).bindParams(id).execute();
    const row = result.rows[0];
    return row ? parse<Collections[N]>(row) : null;
  }

  async list<N extends CollectionName>(name: N, filter: Filter): Promise<Stored<Collections[N]>[]> {
    await prepared();
    const where: string[] = [];
    const values: (string | number)[] = [];
    if (filter.productionId !== undefined) {
      where.push("production_id = ?");
      values.push(filter.productionId);
    }
    if (filter.parentId !== undefined) {
      where.push("parent_id = ?");
      values.push(filter.parentId);
    }
    const clause = where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "";
    const page = filter.limit === undefined
      ? ""
      : ` LIMIT ${Math.trunc(filter.limit)} OFFSET ${Math.trunc(filter.offset ?? 0)}`;
    const statement = sql.prepare<Row>(`SELECT id, rev, body FROM ${name}${clause} ORDER BY sort_key, id${page}`);
    const result = await (values.length > 0 ? statement.bindParams(...values) : statement).execute();
    return result.rows.map((row) => parse<Collections[N]>(row));
  }

  async count(name: CollectionName, productionId: string): Promise<number> {
    await prepared();
    const result = await sql
      .prepare<{ total: number }>(`SELECT COUNT(*) AS total FROM ${name} WHERE production_id = ?`)
      .bindParams(productionId)
      .execute();
    return Number(result.rows[0]?.total ?? 0);
  }

  async put<N extends CollectionName>(name: N, documents: readonly Collections[N][]): Promise<void> {
    await prepared();
    for (let start = 0; start < documents.length; start += BATCH_ROWS) {
      const batch = documents.slice(start, start + BATCH_ROWS);
      const values = batch.flatMap((document) => {
        const keys = keysOf(name, document);
        return [document.id, keys.productionId, keys.parentId, keys.sort, 1, JSON.stringify(withoutRev(document))];
      });
      await sql
        .prepare<UpdateQueryResponse>(
          `INSERT INTO ${name} (id, production_id, parent_id, sort_key, rev, body)
           VALUES ${batch.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}
           ON DUPLICATE KEY UPDATE sort_key = VALUES(sort_key), rev = rev + 1, body = VALUES(body)`,
        )
        .bindParams(...values)
        .execute();
    }
  }

  async swap<N extends CollectionName>(name: N, document: Collections[N], rev: number): Promise<boolean> {
    await prepared();
    const keys = keysOf(name, document);
    const result = await sql
      .prepare<UpdateQueryResponse>(`UPDATE ${name} SET sort_key = ?, rev = rev + 1, body = ? WHERE id = ? AND rev = ?`)
      .bindParams(keys.sort, JSON.stringify(withoutRev(document)), document.id, rev)
      .execute();
    return result.rows.affectedRows === 1;
  }

  async remove(name: CollectionName, ids: readonly string[]): Promise<void> {
    await prepared();
    for (let start = 0; start < ids.length; start += BATCH_ROWS) {
      const batch = ids.slice(start, start + BATCH_ROWS);
      await sql
        .prepare<UpdateQueryResponse>(`DELETE FROM ${name} WHERE id IN (${batch.map(() => "?").join(", ")})`)
        .bindParams(...batch)
        .execute();
    }
  }

  async removeProduction(name: CollectionName, productionId: string): Promise<void> {
    await prepared();
    await sql.prepare<UpdateQueryResponse>(`DELETE FROM ${name} WHERE production_id = ?`).bindParams(productionId).execute();
  }
}
