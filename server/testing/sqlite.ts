import { DatabaseSync } from 'node:sqlite';
import type { SqlDb, SqlStatement } from '../sync';

/**
 * A stand-in for Cloudflare D1 over the SQLite that ships with Node: the same SQL runs in the tests and
 * in the browser scenarios as on Cloudflare. Used by tests only; it is not part of the app or of the server.
 */
export function memoryDb(): SqlDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const plain = (values: unknown[]) => values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)) as never[];
  const statement = (sql: string, values: unknown[] = []): SqlStatement => ({
    bind: (...next) => statement(sql, next),
    first: async <T,>() => (raw.prepare(sql).get(...plain(values)) as T | undefined) ?? null,
    run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...plain(values)).changes) } }),
    all: async <T,>() => ({ results: raw.prepare(sql).all(...plain(values)) as T[] }),
  });
  return {
    raw,
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      raw.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        raw.exec('COMMIT');
        return out;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
