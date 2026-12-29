import { DatabaseSync } from 'node:sqlite';
import type { SqlDb, SqlStatement } from './sync';

/**
 * The part of Cloudflare D1 the synchronisation server uses, over the SQLite that ships with Node.
 * The home server keeps its records in a file; the tests use a database in memory. The SQL is the same as on
 * Cloudflare.
 */
export type LocalDb = SqlDb & { raw: DatabaseSync; close: () => void };

function wrap(raw: DatabaseSync): LocalDb {
  const plain = (values: unknown[]) => values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)) as never[];
  const statement = (sql: string, values: unknown[] = []): SqlStatement => ({
    bind: (...next) => statement(sql, next),
    first: async <T,>() => (raw.prepare(sql).get(...plain(values)) as T | undefined) ?? null,
    run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...plain(values)).changes) } }),
    all: async <T,>() => ({ results: raw.prepare(sql).all(...plain(values)) as T[] }),
  });
  return {
    raw,
    close: () => raw.close(),
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      // One transaction, as D1 runs a batch: either every statement lands or none does.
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

/** A database in memory, for the tests. */
export const memoryDb = (): LocalDb => wrap(new DatabaseSync(':memory:'));

/**
 * A database in a file. The write-ahead log keeps the file whole if the computer is switched off in the middle of
 * a write; `synchronous = FULL` waits until each change is on the disk.
 */
export function fileDb(path: string): LocalDb {
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;');
  return wrap(raw);
}
