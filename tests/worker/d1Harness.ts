import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type BindParams, type Database, type SqlJsStatic } from 'sql.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const MIGRATIONS_DIR = resolve(__dirname, '../../migrations');
const SQL_WASM_PATH = resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm');

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: () => SQL_WASM_PATH,
    });
  }
  return sqlJsPromise;
}

function normalizeParam(value: unknown): number | string | Uint8Array | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (value instanceof Uint8Array) return value;
  return String(value);
}

export interface TestD1Hooks {
  /** Optional async hook called right before executing a `.batch()` call (for race testing). */
  beforeBatch?: (statements: readonly TestPreparedStatement[]) => Promise<void> | void;
  /** Optional hook called right before a `.run()` write (for optimistic concurrency tests). */
  beforeRun?: (sql: string, params: readonly unknown[]) => Promise<void> | void;
}

export class TestPreparedStatement {
  readonly sql: string;
  readonly params: readonly (number | string | Uint8Array | null)[];
  private readonly db: Database;
  private readonly hooks: TestD1Hooks;

  constructor(
    db: Database,
    sql: string,
    hooks: TestD1Hooks,
    params: readonly (number | string | Uint8Array | null)[] = [],
  ) {
    this.db = db;
    this.sql = sql;
    this.hooks = hooks;
    this.params = params;
  }

  bind(...values: unknown[]): TestPreparedStatement {
    return new TestPreparedStatement(
      this.db,
      this.sql,
      this.hooks,
      values.map(normalizeParam),
    );
  }

  executeSync<T = Record<string, unknown>>(): {
    readonly results: T[];
    readonly changes: number;
  } {
    const stmt = this.db.prepare(this.sql);
    try {
      if (this.params.length > 0) {
        stmt.bind(this.params as BindParams);
      }
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      const changes = this.db.getRowsModified();
      return { results: rows, changes };
    } finally {
      stmt.free();
    }
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const { results } = this.executeSync<Record<string, unknown>>();
    if (results.length === 0) return null;
    const row = results[0]!;
    if (colName !== undefined) {
      return (row[colName] as T) ?? null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const { results, changes } = this.executeSync<T>();
    return {
      results,
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: results.length,
        rows_written: changes,
        last_row_id: 0,
        changed_db: changes > 0,
        changes,
      },
    };
  }

  async run(): Promise<D1Result<Record<string, unknown>>> {
    if (this.hooks.beforeRun) {
      await this.hooks.beforeRun(this.sql, this.params);
    }
    const { results, changes } = this.executeSync<Record<string, unknown>>();
    return {
      results,
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: results.length,
        rows_written: changes,
        last_row_id: 0,
        changed_db: changes > 0,
        changes,
      },
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const { results } = this.executeSync<Record<string, unknown>>();
    return results.map((r) => Object.values(r) as unknown as T);
  }
}

export class SqliteD1Harness {
  readonly rawDb: Database;
  readonly hooks: TestD1Hooks;

  constructor(rawDb: Database, hooks: TestD1Hooks = {}) {
    this.rawDb = rawDb;
    this.hooks = hooks;
  }

  prepare(query: string): D1PreparedStatement {
    return new TestPreparedStatement(
      this.rawDb,
      query,
      this.hooks,
    ) as unknown as D1PreparedStatement;
  }

  async batch<T = unknown>(
    statements: readonly D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    const typed = statements as unknown as readonly TestPreparedStatement[];
    if (this.hooks.beforeBatch) {
      await this.hooks.beforeBatch(typed);
    }

    const outputs: D1Result<T>[] = [];
    this.rawDb.run('BEGIN IMMEDIATE');
    try {
      for (const stmt of typed) {
        const { results, changes } = stmt.executeSync<T>();
        outputs.push({
          results,
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: results.length,
            rows_written: changes,
            last_row_id: 0,
            changed_db: changes > 0,
            changes,
          },
        });
      }
      this.rawDb.run('COMMIT');
      return outputs;
    } catch (err) {
      try {
        this.rawDb.run('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction already aborted by SQLite
      }
      throw err;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.rawDb.exec(query);
    return { count: 1, duration: 0 };
  }

  async dump(): Promise<ArrayBuffer> {
    const data = this.rawDb.export();
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }

  close(): void {
    this.rawDb.close();
  }
}

export async function createTestD1(
  hooks: TestD1Hooks = {},
  options: { readonly upToMigration?: string } = {},
): Promise<{
  readonly harness: SqliteD1Harness;
  readonly db: D1Database;
}> {
  const SQL = await getSqlJs();
  const rawDb = new SQL.Database();
  // Mirror Cloudflare D1's enforced PRAGMA foreign_keys = ON during migrations & queries
  rawDb.run('PRAGMA foreign_keys = ON;');
  const migrationFiles = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of migrationFiles) {
    const migrationSql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
    rawDb.exec(migrationSql);
    if (options.upToMigration && file === options.upToMigration) {
      break;
    }
  }
  const harness = new SqliteD1Harness(rawDb, hooks);
  return {
    harness,
    db: harness as unknown as D1Database,
  };
}

export function applyMigrationInTransaction(rawDb: Database, migrationFile: string): void {
  const migrationSql = readFileSync(resolve(MIGRATIONS_DIR, migrationFile), 'utf8');
  rawDb.run('BEGIN IMMEDIATE;');
  try {
    rawDb.exec(migrationSql);
    rawDb.run('COMMIT;');
  } catch (err) {
    try {
      rawDb.run('ROLLBACK;');
    } catch {
      // Ignore rollback errors if SQLite already aborted
    }
    throw err;
  }
}
