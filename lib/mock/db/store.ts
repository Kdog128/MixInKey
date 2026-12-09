/**
 * State of the mock-mode in-memory DB: one row array per table in
 * `MOCK_TABLES`, plus the set of visitor client_ids that already got their
 * lazy demo seed. It lives on `globalThis`, so every route bundle and HMR
 * reload in the Next.js process shares one DB.
 *
 * Created on first access: loaded from `MOCK_DB_FILE` when that file exists,
 * otherwise seeded from the catalog (`seed.ts`, per `MOCK_SEED`). With
 * `MOCK_DB_FILE=<path>` (`1` means `.mock-db.json`, gitignored) every change
 * is written back as JSON after a short debounce; IO errors are logged, never
 * thrown.
 *
 * Used by `client.ts` (the supabase-js–compatible query builder) and tests.
 * Key exports: `mockDb`, `ensureClientSeeded`, `markDirty`, `flushMockDb`,
 * `resetMockDb`, `MockDbState`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { MOCK_TABLES, type MockTables, type TableName } from "@/lib/mock/db/schema";
import { seedClientTables, seedGlobalTables } from "@/lib/mock/db/seed";

export interface MockDbState {
  tables: MockTables;
  seededClients: Set<string>;
}

const WRITE_DELAY_MS = 200;

const holder = globalThis as typeof globalThis & {
  __mixinkeyMockDb?: MockDbState;
  __mixinkeyMockDbWrite?: ReturnType<typeof setTimeout>;
};

function emptyTables(): MockTables {
  return Object.fromEntries(Object.keys(MOCK_TABLES).map((name) => [name, []])) as unknown as MockTables;
}

function dbFile(): string | null {
  const value = process.env.MOCK_DB_FILE?.trim();
  if (!value || value === "0") return null;
  return resolve(value === "1" ? ".mock-db.json" : value);
}

function load(file: string): MockDbState | null {
  if (!existsSync(file)) return null;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as {
      tables?: Partial<MockTables>;
      seededClients?: string[];
    };
    const tables = emptyTables();
    for (const name of Object.keys(tables) as TableName[]) tables[name] = saved.tables?.[name] ?? [];
    return { tables, seededClients: new Set(saved.seededClients ?? []) };
  } catch (err) {
    console.warn(`[mock-db] Ignoring unreadable ${file}:`, err);
    return null;
  }
}

/** The DB, created on first use (loaded from `MOCK_DB_FILE`, else seeded). */
export function mockDb(): MockDbState {
  if (holder.__mixinkeyMockDb) return holder.__mixinkeyMockDb;

  const file = dbFile();
  const loaded = file ? load(file) : null;
  if (loaded) return (holder.__mixinkeyMockDb = loaded);

  const tables = emptyTables();
  seedGlobalTables(tables);
  holder.__mixinkeyMockDb = { tables, seededClients: new Set() };
  markDirty();
  return holder.__mixinkeyMockDb;
}

/** Gives a visitor the per-visitor demo seed the first time their client_id shows up. */
export function ensureClientSeeded(clientId: string): void {
  const db = mockDb();
  if (db.seededClients.has(clientId)) return;
  db.seededClients.add(clientId);
  seedClientTables(db.tables, clientId);
  markDirty();
}

/** Schedules a debounced write to `MOCK_DB_FILE` (no-op without it). */
export function markDirty(): void {
  if (!dbFile()) return;
  clearTimeout(holder.__mixinkeyMockDbWrite);
  holder.__mixinkeyMockDbWrite = setTimeout(flushMockDb, WRITE_DELAY_MS).unref();
}

/** Writes the DB to `MOCK_DB_FILE` now. */
export function flushMockDb(): void {
  clearTimeout(holder.__mixinkeyMockDbWrite);
  const file = dbFile();
  const db = holder.__mixinkeyMockDb;
  if (!file || !db) return;
  try {
    writeFileSync(file, JSON.stringify({ tables: db.tables, seededClients: [...db.seededClients] }));
  } catch (err) {
    console.warn(`[mock-db] Could not write ${file}:`, err);
  }
}

/** Drops the in-memory DB (tests); the next access re-creates it. */
export function resetMockDb(): void {
  clearTimeout(holder.__mixinkeyMockDbWrite);
  delete holder.__mixinkeyMockDb;
}
