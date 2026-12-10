/**
 * In-memory supabase-js–compatible client for mock mode (`MOCK_APIS=1`).
 * `createSupabaseServerClient()` (`lib/supabase.ts`) returns it instead of the
 * real client, so every API route runs against `store.ts` and production is
 * never touched — even when Supabase env vars are set.
 *
 * Supported PostgREST subset (what the app uses, plus CONVENTIONS.md's list):
 * - `from(table)` → `select(columns, { count, head })`, `insert`, `update`,
 *   `upsert(values, { onConflict, ignoreDuplicates })`, `delete`; `.select()`
 *   after a write returns the affected rows. Writes are atomic.
 * - Columns: `*`, `a, b`, `alias:col`, and embedded resources through schema
 *   `references`: `child(count)`, `child(a, b)` (one-to-many) and
 *   `parent(a)` (many-to-one).
 * - Filters: `eq neq gt gte lt lte in is like ilike contains containedBy
 *   overlaps`, `match({…})`, `not(col, op, value)`, `filter(col, op, value)`
 *   and `or("a.eq.1,b.not.is.null,and(…)")` with PostgREST operators (incl.
 *   regex `match`/`imatch`). SQL three-valued logic: a comparison with NULL
 *   never matches, even under `not`.
 * - Modifiers: `order` (asc nulls last / desc nulls first, `nullsFirst`),
 *   `limit`, `range`, `single`, `maybeSingle`.
 * - PostgREST-shaped errors (`{ message, code, details, hint }`): unknown
 *   table 42P01, unknown column 42703, not-null 23502, unique 23505, foreign
 *   key 23503 (`on delete cascade` honoured), bad `onConflict` 42P10,
 *   `single()` on ≠ 1 row PGRST116, unfiltered update/delete 21000
 *   (Supabase's safeupdate).
 * - Foreign keys `on delete cascade | restrict | set null`, and a schema
 *   `touch` column (`updated_at`) set to now() on every update, like the
 *   migrations' trigger, always later than it was (Postgres stamps to the
 *   microsecond, so a compare-and-swap on it sees every write; the mock's
 *   milliseconds alone wouldn't).
 *
 * - `rpc(fn, args)` for the migrations' functions emulated in `RPC`:
 *   `start_research_run` (one dig at a time per gig), `claim_research_run` (returns the claimed row in an array, like a
 *   `setof` function), `heartbeat_research_run` (boolean), `dig_renumber`
 *   (rows updated), `recs_record_reaction` (boolean; one synchronous step,
 *   so as atomic as the transaction it emulates), the share
 *   reads `shared_gig` / `shared_tracklist` (JSON or null), the accounts
 *   claim functions from `claim.ts`, the backup's all-or-nothing
 *   `restore_backup_replace` / `restore_backup_merge` from `restore.ts` (each run in one go), and the taste
 *   profile's partial `patch_taste_learned` from `taste.ts`. Unknown
 *   functions answer PGRST202, like PostgREST before a migration is applied.
 * - Upserts check NOT NULL on the proposed row (values + defaults) before
 *   ON CONFLICT, like Postgres: leaving out a required column fails even
 *   when the row exists.
 *
 * Per-visitor tables trigger the lazy demo seed for every client_id the query
 * names (an `eq`/`match` on `client_id`, or `client_id` in written rows).
 * Unsupported syntax throws, so a gap fails loudly instead of silently
 * returning wrong rows. To extend: add the method here and a test in
 * `client.test.ts`.
 *
 * Key export: `createMockSupabaseClient`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MOCK_TABLES,
  materializeRow,
  tableSchema,
  touchedAt,
  type MockTables,
  type Row,
  type TableName,
  type TableSchema,
} from "@/lib/mock/db/schema";
import { CLAIM_RPC, RpcError } from "@/lib/mock/db/claim";
import { restoreBackupMerge, restoreBackupReplace } from "@/lib/mock/db/restore";
import { patchTasteLearned } from "@/lib/mock/db/taste";
import { ensureClientSeeded, markDirty, mockDb } from "@/lib/mock/db/store";

export interface MockResult {
  data: unknown;
  error: { message: string; code: string; details: string | null; hint: string | null } | null;
  count: number | null;
  status: number;
  statusText: string;
}

const STATUS_TEXT: Record<number, string> = {
  200: "OK",
  201: "Created",
  204: "No Content",
  400: "Bad Request",
  404: "Not Found",
  406: "Not Acceptable",
  409: "Conflict",
};

class DbError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: string | null = null
  ) {
    super(message);
  }
}

/** JSON round trip: what a value looks like after crossing the wire. */
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// ─── Values and predicates ───────────────────────────────────────────────────

/** SQL three-valued logic: null = unknown (a comparison involving NULL). */
type Tri = boolean | null;
type Predicate = (row: Row) => Tri;

const isNull = (value: unknown) => value === null || value === undefined;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]/;

const NUMERIC = /^\s*-?\d+(\.\d+)?\s*$/;
const toNumber = (value: unknown) =>
  typeof value === "number" ? value : typeof value === "string" && NUMERIC.test(value) ? Number(value) : NaN;

/** Postgres-ish comparison of a stored value with a filter value (often a string). */
function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" || typeof b === "number") {
    const [x, y] = [toNumber(a), toNumber(b)];
    if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  }
  if (typeof a === "string" && typeof b === "string" && TIMESTAMP.test(a) && TIMESTAMP.test(b)) {
    const [x, y] = [Date.parse(a), Date.parse(b)];
    if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  }
  const x = typeof a === "string" ? a : JSON.stringify(a);
  const y = typeof b === "string" ? b : JSON.stringify(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Splits on commas outside quotes and brackets: `a.eq.1,and(b.gt.2,c.lt.3)`. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && text[i - 1] !== "\\") quoted = !quoted;
    else if (quoted) continue;
    else if (c === "(" || c === "{") depth++;
    else if (c === ")" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

const unquote = (text: string) => /^"([\s\S]*)"$/.exec(text)?.[1].replace(/\\"/g, '"') ?? text;

/** A JS array, or a PostgREST list literal `(a,b)` / `{a,b}`. */
function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return splitTopLevel(value.replace(/^[({]|[)}]$/g, "")).map(unquote);
  return [value];
}

const has = (list: unknown[], item: unknown) => list.some((x) => compare(x, item) === 0);
const isRecord = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function likePattern(pattern: string, flags: string): RegExp {
  const body = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/[%*]/g, ".*")
    .replace(/_/g, ".");
  return new RegExp(`^${body}$`, `s${flags}`);
}

const OPERATORS: Record<string, (value: unknown, arg: unknown) => boolean> = {
  eq: (v, a) => compare(v, a) === 0,
  neq: (v, a) => compare(v, a) !== 0,
  gt: (v, a) => compare(v, a) > 0,
  gte: (v, a) => compare(v, a) >= 0,
  lt: (v, a) => compare(v, a) < 0,
  lte: (v, a) => compare(v, a) <= 0,
  in: (v, a) => has(asList(a), v),
  like: (v, a) => likePattern(String(a), "").test(String(v)),
  ilike: (v, a) => likePattern(String(a), "i").test(String(v)),
  match: (v, a) => new RegExp(String(a)).test(String(v)),
  imatch: (v, a) => new RegExp(String(a), "i").test(String(v)),
  cs: (v, a) =>
    Array.isArray(v)
      ? asList(a).every((x) => has(v, x))
      : isRecord(v) && isRecord(a) && Object.entries(a).every(([k, x]) => compare(v[k], x) === 0),
  cd: (v, a) => Array.isArray(v) && v.every((x) => has(asList(a), x)),
  ov: (v, a) => Array.isArray(v) && asList(a).some((x) => has(v, x)),
};

const negate =
  (predicate: Predicate): Predicate =>
  (row) => {
    const result = predicate(row);
    return result === null ? null : !result;
  };

/** AND (`stop` = false) or OR (`stop` = true) over predicates, with SQL NULL semantics. */
const combine =
  (predicates: Predicate[], stop: boolean): Predicate =>
  (row) => {
    let result: Tri = !stop;
    for (const predicate of predicates) {
      const value = predicate(row);
      if (value === stop) return stop;
      if (value === null) result = null;
    }
    return result;
  };

/** `column <op> arg`, where op may be prefixed `not.` (PostgREST spelling). */
function leaf(column: string, op: string, arg: unknown): Predicate {
  if (op.startsWith("not.")) return negate(leaf(column, op.slice(4), arg));
  if (op === "is") {
    const want = arg === "null" ? null : arg === "true" ? true : arg === "false" ? false : arg;
    return (row) => (want === null ? isNull(row[column]) : row[column] === want);
  }
  const test = OPERATORS[op];
  if (!test) {
    throw new Error(`[mock-db] Unsupported filter operator "${op}" — add it to lib/mock/db/client.ts`);
  }
  return (row) => (isNull(row[column]) ? null : test(row[column], arg));
}

/** One PostgREST logic-tree item: `col.[not.]op.value` or `[not.]and(…)` / `[not.]or(…)`. */
function condition(expr: string, column: (name: string) => string): Predicate {
  const group = /^(not\.)?(and|or)\(([\s\S]*)\)$/.exec(expr);
  if (group) {
    const combined = combine(
      splitTopLevel(group[3]).map((part) => condition(part, column)),
      group[2] === "or"
    );
    return group[1] ? negate(combined) : combined;
  }
  const match = /^([^.]+)\.((?:not\.)?\w+)\.([\s\S]*)$/.exec(expr);
  if (!match) throw new Error(`[mock-db] Unparseable filter "${expr}"`);
  return leaf(column(match[1]), match[2], unquote(match[3]));
}

// ─── Select lists and embedded resources ─────────────────────────────────────

type SelectItem =
  | { kind: "all" }
  | { kind: "column"; name: string; alias: string }
  | { kind: "embed"; table: TableName; alias: string; items: SelectItem[] | "count" };

interface Relation {
  many: boolean;
  /** Column on this row and on the embedded row that must be equal. */
  local: string;
  foreign: string;
}

const noRelation = (table: string, child: string) =>
  new DbError(
    400,
    "PGRST200",
    `Could not find a relationship between '${table}' and '${child}' in the schema cache`
  );

/** How `child` is embedded under `table`: via a child → table or a table → child foreign key. */
function relation(table: TableName, child: TableName): Relation {
  for (const [column, fk] of Object.entries((MOCK_TABLES[child] as TableSchema).references ?? {})) {
    if (fk.table === table) return { many: true, local: fk.column, foreign: column };
  }
  for (const [column, fk] of Object.entries((MOCK_TABLES[table] as TableSchema).references ?? {})) {
    if (fk.table === child) return { many: false, local: column, foreign: fk.column };
  }
  throw noRelation(table, child);
}

function parseSelect(table: TableName, spec: string): SelectItem[] {
  const schema = MOCK_TABLES[table] as TableSchema;
  return splitTopLevel(spec.replace(/\s+/g, "")).map((part): SelectItem => {
    if (part === "*") return { kind: "all" };
    const match = /^(?:(\w+):)?(\w+)(?:\((.*)\))?$/.exec(part);
    if (!match) throw new Error(`[mock-db] Unsupported select item "${part}"`);
    const [, alias = match[2], name, inner] = match;
    if (inner === undefined) {
      if (!schema.columns.includes(name)) {
        throw new DbError(400, "42703", `column ${table}.${name} does not exist`);
      }
      return { kind: "column", name, alias };
    }
    if (!tableSchema(name)) throw noRelation(table, name);
    const child = name as TableName;
    relation(table, child);
    return {
      kind: "embed",
      table: child,
      alias,
      items: inner === "count" ? "count" : parseSelect(child, inner),
    };
  });
}

function project(tables: MockTables, table: TableName, row: Row, items: SelectItem[]): Row {
  const out: Row = {};
  for (const item of items) {
    if (item.kind === "all") Object.assign(out, row);
    else if (item.kind === "column") out[item.alias] = row[item.name] ?? null;
    else {
      const { many, local, foreign } = relation(table, item.table);
      const related = tables[item.table].filter(
        (r) => !isNull(row[local]) && compare(r[foreign], row[local]) === 0
      );
      if (item.items === "count") out[item.alias] = [{ count: related.length }];
      else {
        const projected = related.map((r) => project(tables, item.table, r, item.items as SelectItem[]));
        out[item.alias] = many ? projected : (projected[0] ?? null);
      }
    }
  }
  return out;
}

// ─── Constraints ─────────────────────────────────────────────────────────────

/** Checks `changed` rows (already placed in `next`, the table's new contents). */
function checkNotNull(table: TableName, rows: Row[]): void {
  const schema = MOCK_TABLES[table] as TableSchema;
  for (const row of rows) {
    for (const column of [...schema.primaryKey, ...(schema.notNull ?? [])]) {
      if (isNull(row[column])) {
        throw new DbError(
          400,
          "23502",
          `null value in column "${column}" of relation "${table}" violates not-null constraint`
        );
      }
    }
  }
}

function checkConstraints(tables: MockTables, table: TableName, next: Row[], changed: Row[]): void {
  const schema = MOCK_TABLES[table] as TableSchema;
  checkNotNull(table, changed);
  for (const row of changed) {
    for (const key of [schema.primaryKey, ...(schema.unique ?? [])]) {
      if (key.some((column) => isNull(row[column]))) continue;
      if (
        next.some(
          (other) => other !== row && key.every((column) => compare(other[column], row[column]) === 0)
        )
      ) {
        const name = key === schema.primaryKey ? `${table}_pkey` : `${table}_${key.join("_")}_key`;
        throw new DbError(
          409,
          "23505",
          `duplicate key value violates unique constraint "${name}"`,
          `Key (${key.join(", ")})=(${key.map((column) => row[column]).join(", ")}) already exists.`
        );
      }
    }
    for (const [column, fk] of Object.entries(schema.references ?? {})) {
      if (isNull(row[column])) continue;
      const parents = fk.table === table ? next : tables[fk.table as TableName];
      if (!parents.some((parent) => compare(parent[fk.column], row[column]) === 0)) {
        throw new DbError(
          409,
          "23503",
          `insert or update on table "${table}" violates foreign key constraint "${table}_${column}_fkey"`,
          `Key (${column})=(${row[column]}) is not present in table "${fk.table}".`
        );
      }
    }
  }
}

/** Deletes `doomed` from `tables[table]`, cascading, nulling or refusing per foreign keys. */
function removeRows(tables: MockTables, table: TableName, doomed: Set<Row>): void {
  for (const [child, schema] of Object.entries(MOCK_TABLES) as [TableName, TableSchema][]) {
    for (const [column, fk] of Object.entries(schema.references ?? {})) {
      if (fk.table !== table) continue;
      const keys = [...doomed].map((row) => row[fk.column]).filter((key) => !isNull(key));
      const references = (row: Row) => !isNull(row[column]) && has(keys, row[column]);
      const children = tables[child].filter(references);
      if (children.length === 0) continue;
      if (fk.onDelete === "restrict") {
        throw new DbError(
          409,
          "23503",
          `update or delete on table "${table}" violates foreign key constraint "${child}_${column}_fkey" on table "${child}"`
        );
      }
      if (fk.onDelete === "set null") {
        // New row objects: the staged tables must not share mutations with the committed ones.
        // Rows being deleted themselves (a self-reference) stay as they are, so the filter below still drops them.
        tables[child] = tables[child].map((row) =>
          references(row) && !doomed.has(row) ? { ...row, [column]: null } : row
        );
      } else {
        removeRows(tables, child, new Set(children));
      }
    }
  }
  tables[table] = tables[table].filter((row) => !doomed.has(row));
}

function sortRows(rows: Row[], orders: { column: string; ascending: boolean; nullsFirst: boolean }[]): Row[] {
  return [...rows].sort((a, b) => {
    for (const { column, ascending, nullsFirst } of orders) {
      const [x, y] = [a[column], b[column]];
      if (isNull(x) || isNull(y)) {
        if (isNull(x) && isNull(y)) continue;
        return isNull(x) === nullsFirst ? -1 : 1;
      }
      const diff = compare(x, y);
      if (diff !== 0) return ascending ? diff : -diff;
    }
    return 0;
  });
}

// ─── Query builder ───────────────────────────────────────────────────────────

type Action = "select" | "insert" | "update" | "upsert" | "delete";
type CountOption = { count?: "exact" | "planned" | "estimated" };

export class MockQuery implements PromiseLike<MockResult> {
  private action: Action = "select";
  private columns = "*";
  private returning = false;
  private head = false;
  private counting = false;
  private values: Row[] = [];
  private onConflict?: string;
  private ignoreDuplicates = false;
  private readonly filters: Predicate[] = [];
  private readonly orders: { column: string; ascending: boolean; nullsFirst: boolean }[] = [];
  private offset = 0;
  private max = Infinity;
  private cardinality: "single" | "maybeSingle" | null = null;
  private readonly clientIds = new Set<string>();
  private readonly unknownColumns: string[] = [];
  private readonly schema: TableSchema | undefined;

  constructor(private readonly table: string) {
    this.schema = tableSchema(table);
  }

  select(columns = "*", options: CountOption & { head?: boolean } = {}): this {
    if (this.action === "select") {
      this.head = options.head ?? false;
      this.counting = Boolean(options.count);
    } else {
      this.returning = true;
    }
    this.columns = columns;
    return this;
  }

  /** `defaultToNull` is accepted for supabase-js parity; every inserted row here takes its own defaults (`missing=default`). */
  insert(values: Row | Row[], options: CountOption & { defaultToNull?: boolean } = {}): this {
    return this.write("insert", values, options);
  }

  upsert(
    values: Row | Row[],
    options: CountOption & { onConflict?: string; ignoreDuplicates?: boolean } = {}
  ): this {
    this.onConflict = options.onConflict;
    this.ignoreDuplicates = options.ignoreDuplicates ?? false;
    return this.write("upsert", values, options);
  }

  update(values: Row, options: CountOption = {}): this {
    return this.write("update", values, options);
  }

  delete(options: CountOption = {}): this {
    return this.write("delete", [], options);
  }

  eq(column: string, value: unknown): this {
    if (column === "client_id" && typeof value === "string") this.clientIds.add(value);
    return this.where(column, "eq", value);
  }

  neq(column: string, value: unknown): this {
    return this.where(column, "neq", value);
  }

  gt(column: string, value: unknown): this {
    return this.where(column, "gt", value);
  }

  gte(column: string, value: unknown): this {
    return this.where(column, "gte", value);
  }

  lt(column: string, value: unknown): this {
    return this.where(column, "lt", value);
  }

  lte(column: string, value: unknown): this {
    return this.where(column, "lte", value);
  }

  in(column: string, values: readonly unknown[]): this {
    return this.where(column, "in", values);
  }

  is(column: string, value: null | boolean): this {
    return this.where(column, "is", value);
  }

  like(column: string, pattern: string): this {
    return this.where(column, "like", pattern);
  }

  ilike(column: string, pattern: string): this {
    return this.where(column, "ilike", pattern);
  }

  contains(column: string, value: unknown): this {
    return this.where(column, "cs", value);
  }

  containedBy(column: string, value: unknown): this {
    return this.where(column, "cd", value);
  }

  overlaps(column: string, value: unknown): this {
    return this.where(column, "ov", value);
  }

  match(query: Row): this {
    for (const [column, value] of Object.entries(query)) this.eq(column, value);
    return this;
  }

  not(column: string, operator: string, value: unknown): this {
    this.filters.push(
      negate(leaf(this.column(column), operator, typeof value === "string" ? unquote(value) : value))
    );
    return this;
  }

  filter(column: string, operator: string, value: unknown): this {
    return this.where(column, operator, typeof value === "string" ? unquote(value) : value);
  }

  or(filters: string): this {
    const predicates = splitTopLevel(filters).map((expr) => condition(expr, (name) => this.column(name)));
    this.filters.push(combine(predicates, true));
    return this;
  }

  order(column: string, options: { ascending?: boolean; nullsFirst?: boolean } = {}): this {
    const ascending = options.ascending ?? true;
    this.orders.push({
      column: this.column(column),
      ascending,
      nullsFirst: options.nullsFirst ?? !ascending,
    });
    return this;
  }

  limit(count: number): this {
    this.max = count;
    return this;
  }

  range(from: number, to: number): this {
    this.offset = from;
    this.max = to - from + 1;
    return this;
  }

  single(): this {
    this.cardinality = "single";
    return this;
  }

  maybeSingle(): this {
    this.cardinality = "maybeSingle";
    return this;
  }

  /**
   * Runs the query now, synchronously. Mock-internal: an emulated database
   * function made of several queries runs start to finish this way, so no
   * other request's write lands in between (as a transaction would ensure).
   */
  now(): MockResult {
    return this.execute();
  }

  then<A = MockResult, B = never>(
    onfulfilled?: ((value: MockResult) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null
  ): Promise<A | B> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  private write(action: Action, values: Row | Row[], options: CountOption): this {
    this.action = action;
    this.values = wire(Array.isArray(values) ? values : [values]);
    this.counting = Boolean(options.count);
    return this;
  }

  private where(column: string, op: string, value: unknown): this {
    this.filters.push(leaf(this.column(column), op, value));
    return this;
  }

  private column(name: string): string {
    if (this.schema && !this.schema.columns.includes(name)) this.unknownColumns.push(name);
    return name;
  }

  private execute(): MockResult {
    try {
      const { rows, count, tables, commit } = this.run();
      const result = this.respond(rows, count, tables);
      if (commit) {
        commit();
        markDirty();
      }
      return result;
    } catch (err) {
      if (!(err instanceof DbError)) throw err;
      const error = { message: err.message, code: err.code, details: err.details, hint: null };
      return { data: null, error, count: null, status: err.status, statusText: STATUS_TEXT[err.status] };
    }
  }

  private run(): { rows: Row[]; count: number; tables: MockTables; commit?: () => void } {
    const schema = this.schema;
    if (!schema) throw new DbError(404, "42P01", `relation "public.${this.table}" does not exist`);
    const table = this.table as TableName;
    for (const value of this.values) Object.keys(value).forEach((key) => this.column(key));
    if (this.unknownColumns.length > 0) {
      throw new DbError(400, "42703", `column ${table}.${this.unknownColumns[0]} does not exist`);
    }

    if (schema.clientScoped) {
      for (const value of this.values)
        if (typeof value.client_id === "string") this.clientIds.add(value.client_id);
      this.clientIds.forEach(ensureClientSeeded);
    }

    const db = mockDb();
    const staged: MockTables = { ...db.tables };
    const current = staged[table];
    const matches = (row: Row) => this.filters.every((predicate) => predicate(row) === true);
    const commit = () => {
      db.tables = staged;
    };

    switch (this.action) {
      case "select": {
        const rows = sortRows(current.filter(matches), this.orders);
        return { rows: rows.slice(this.offset, this.offset + this.max), count: rows.length, tables: staged };
      }
      case "insert": {
        const rows = this.values.map((value) => materializeRow(schema, value));
        staged[table] = [...current, ...rows];
        checkConstraints(staged, table, staged[table], rows);
        return { rows, count: rows.length, tables: staged, commit };
      }
      case "upsert": {
        const target = this.onConflict?.split(",").map((column) => column.trim()) ?? [...schema.primaryKey];
        const constraints = [schema.primaryKey, ...(schema.unique ?? [])];
        if (
          !constraints.some((key) => key.length === target.length && key.every((c) => target.includes(c)))
        ) {
          throw new DbError(
            400,
            "42P10",
            "there is no unique or exclusion constraint matching the ON CONFLICT specification"
          );
        }
        // Like Postgres, the proposed row (values + defaults) must pass NOT NULL before ON CONFLICT is
        // considered, so an upsert that leaves out a required column fails even when the row exists.
        checkNotNull(table, this.values.map((value) => materializeRow(schema, value)));
        const next = [...current];
        const rows: Row[] = [];
        for (const value of this.values) {
          const index = next.findIndex((row) =>
            target.every((column) => !isNull(value[column]) && compare(row[column], value[column]) === 0)
          );
          if (index < 0) {
            next.push(materializeRow(schema, value));
            rows.push(next[next.length - 1]);
          } else if (!this.ignoreDuplicates) {
            next[index] = this.touched({ ...next[index], ...value });
            rows.push(next[index]);
          }
        }
        staged[table] = next;
        checkConstraints(staged, table, next, rows);
        return { rows, count: rows.length, tables: staged, commit };
      }
      case "update": {
        this.requireFilter();
        const rows: Row[] = [];
        staged[table] = current.map((row) => {
          if (!matches(row)) return row;
          rows.push(this.touched({ ...row, ...this.values[0] }));
          return rows[rows.length - 1];
        });
        checkConstraints(staged, table, staged[table], rows);
        return { rows, count: rows.length, tables: staged, commit };
      }
      case "delete": {
        this.requireFilter();
        const rows = current.filter(matches);
        removeRows(staged, table, new Set(rows));
        return { rows, count: rows.length, tables: staged, commit };
      }
    }
  }

  /** An updated row with the schema's `touch` column set to now (the updated_at trigger). */
  private touched(row: Row): Row {
    const column = this.schema?.touch;
    return column ? { ...row, [column]: touchedAt(row[column]) } : row;
  }

  private requireFilter(): void {
    if (this.filters.length === 0) {
      throw new DbError(400, "21000", `${this.action.toUpperCase()} requires a WHERE clause`);
    }
  }

  private respond(rows: Row[], count: number, tables: MockTables): MockResult {
    const created = this.action === "insert" || this.action === "upsert";
    const status = created ? 201 : this.action === "select" || this.returning ? 200 : 204;
    const result = (data: unknown): MockResult => ({
      data,
      error: null,
      count: this.counting ? count : null,
      status,
      statusText: STATUS_TEXT[status],
    });

    const table = this.table as TableName;
    const items = parseSelect(table, this.columns);
    if (this.head || (this.action !== "select" && !this.returning)) return result(null);

    const data = wire(rows.map((row) => project(tables, table, row, items)));
    if (!this.cardinality) return result(data);
    if (data.length === 1) return result(data[0]);
    if (data.length === 0 && this.cardinality === "maybeSingle") return result(null);
    throw new DbError(
      406,
      "PGRST116",
      "JSON object requested, multiple (or no) rows returned",
      `The result contains ${data.length} rows`
    );
  }
}

// ─── RPC (Postgres functions) ────────────────────────────────────────────────

type RpcFunction = (args: Row) => unknown;

const leaseSeconds = (value: unknown) => Math.max(5, Math.min(typeof value === "number" ? value : 60, 900));
const isoIn = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

/** A live share token of one of `scopes` (see 20261209020300_cycle_share.sql), joined to its gig. */
function sharedGigRow(token: unknown, scopes: readonly string[]): { token: Row; gig: Row } | null {
  const db = mockDb();
  const now = Date.now();
  const row = db.tables.share_tokens.find((t) => t.token === token);
  if (!row || !scopes.includes(String(row.scope)) || row.revoked_at != null) return null;
  if (row.expires_at != null && Date.parse(String(row.expires_at)) <= now) return null;
  const gig = db.tables.gigs.find((g) => g.id === row.gig_id && g.client_id === row.client_id);
  return gig ? { token: row, gig } : null;
}

const pick = (row: Row, keys: readonly string[]): Row => Object.fromEntries(keys.map((key) => [key, row[key] ?? null]));

const POOL_SHARE_COLUMNS = [
  "position", "spotify_id", "title", "artist", "mix", "album", "bpm", "musical_key", "camelot", "energy", "danceability", "genres",
  "year", "release_date", "duration_ms", "artwork_url", "preview_url", "sources", "confidence", "reason", "is_wildcard",
] as const;

const SHARED_EVENT_TYPES = new Set(["track_started", "back", "session_ended"]);
const asObject = (value: unknown): Row | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : null);
const textOrNull = (value: unknown) => (value == null ? null : typeof value === "string" ? value : JSON.stringify(value));
const numberOrNull = (value: unknown) => (typeof value === "number" ? value : null);

/** Emulations of the migrations' functions, with the same rules (see 20261209020100_cycle_dig.sql). */
const RPC: Record<string, RpcFunction> = {
  /** Claims the oldest queued run or running run with an expired lease (or `p_run_id`, if claimable). Returns 0 or 1 rows. */
  /** One dig or re-dig at a time per gig (20261209170000_start_research_run.sql): the active one, or the new run. Runs in one step. */
  start_research_run({ p_client_id, p_gig_id, p_run }) {
    const db = mockDb();
    const run = asObject(p_run);
    if (typeof p_client_id !== "string" || typeof p_gig_id !== "string" || !run) {
      throw new RpcError("22023", "start_research_run: a visitor id, a gig id and the run are required");
    }
    if (!db.tables.gigs.some((g) => g.id === p_gig_id && g.client_id === p_client_id)) {
      throw new RpcError("23503", "start_research_run: the gig is not this visitor's");
    }
    if ((run.kind ?? "dig") === "refill") throw new RpcError("22023", "start_research_run: refills start elsewhere");
    const latest = sortRows(
      db.tables.research_runs.filter((r) => r.gig_id === p_gig_id && r.client_id === p_client_id && r.kind !== "refill"),
      [{ column: "created_at", ascending: false, nullsFirst: false }]
    )[0];
    if (latest && (latest.status === "queued" || latest.status === "running")) return { created: false, run: latest };
    const { id: _id, created_at: _created, updated_at: _updated, ...values } = run;
    const { data, error } = new MockQuery("research_runs").insert({ ...values, client_id: p_client_id, gig_id: p_gig_id }).select("*").single().now();
    if (error) throw new RpcError(error.code, error.message);
    return { created: true, run: data };
  },
  claim_research_run({ p_worker, p_lease_seconds, p_run_id }) {
    const db = mockDb();
    const now = Date.now();
    const claimable = sortRows(
      db.tables.research_runs.filter(
        (run) =>
          (p_run_id == null || run.id === p_run_id) &&
          (run.status === "queued" ||
            (run.status === "running" && Date.parse(String(run.lease_expires_at ?? "")) < now))
      ),
      [{ column: "created_at", ascending: true, nullsFirst: false }]
    )[0];
    if (!claimable) return [];
    const stamp = new Date(now).toISOString();
    const claimed: Row = {
      ...claimable,
      status: "running",
      lease_owner: p_worker,
      lease_expires_at: isoIn(leaseSeconds(p_lease_seconds)),
      heartbeat_at: stamp,
      started_at: claimable.started_at ?? stamp,
      attempts: Number(claimable.attempts ?? 0) + 1,
      updated_at: stamp,
    };
    db.tables = { ...db.tables, research_runs: db.tables.research_runs.map((run) => (run === claimable ? claimed : run)) };
    markDirty();
    return [claimed];
  },
  /** One visitor's pool or bench positions (bench: plus rank fields) in one write; rows that are gone stay gone (20261210000000_dig_renumber.sql). */
  dig_renumber({ p_table, p_client_id, p_rows }) {
    if (p_table !== "gig_pool_tracks" && p_table !== "gig_bench_tracks") throw new DbError(400, "22023", `dig_renumber: unknown table ${String(p_table)}`);
    const db = mockDb();
    const byId = new Map(((p_rows ?? []) as Row[]).map((r) => [String(r.id), r]));
    const stamp = new Date().toISOString();
    let updated = 0;
    const rows = db.tables[p_table].map((row) => {
      const r = row.client_id === p_client_id ? byId.get(String(row.id)) : undefined;
      if (!r) return row;
      updated++;
      const ranks = p_table === "gig_bench_tracks" ? { ...("rank_score" in r && { rank_score: r.rank_score }), ...("rank_reason" in r && { rank_reason: r.rank_reason }) } : {};
      return { ...row, position: Number(r.position), ...ranks, updated_at: stamp };
    });
    db.tables = { ...db.tables, [p_table]: rows };
    markDirty();
    return updated;
  },
  /** Extends the lease while `p_worker` holds it on a running run; false when the lease was lost. */
  heartbeat_research_run({ p_run_id, p_worker, p_lease_seconds }) {
    const db = mockDb();
    const held = db.tables.research_runs.find(
      (run) => run.id === p_run_id && run.status === "running" && run.lease_owner === p_worker
    );
    if (!held) return false;
    const stamp = new Date().toISOString();
    const next = { ...held, heartbeat_at: stamp, lease_expires_at: isoIn(leaseSeconds(p_lease_seconds)), updated_at: stamp };
    db.tables = { ...db.tables, research_runs: db.tables.research_runs.map((run) => (run === held ? next : run)) };
    markDirty();
    return true;
  },
  /** A gig and its pool for a live pool token (20261209047000_share_scope_set_owner.sql), else null. */
  shared_gig({ p_token }) {
    const found = sharedGigRow(p_token, ["pool"]);
    if (!found) return null;
    const { gig, token } = found;
    const pool = sortRows(
      mockDb().tables.gig_pool_tracks.filter((p) => p.gig_id === gig.id && p.client_id === gig.client_id),
      [
        { column: "position", ascending: true, nullsFirst: false },
        { column: "created_at", ascending: true, nullsFirst: false },
      ]
    );
    return {
      scope: token.scope,
      gig: pick(gig, ["name", "brief", "brief_settings", "gig_date", "start_time", "end_time", "status", "pool_ordered", "created_at"]),
      pool: pool.map((p) => pick(p, POOL_SHARE_COLUMNS)),
    };
  },
  /** A gig's public fields and its played set for a live tracklist token (20261209040000_review_share.sql; the plan cut to played tracks by 20261209120000), else null. */
  shared_tracklist({ p_token }) {
    const found = sharedGigRow(p_token, ["tracklist"]);
    if (!found) return null;
    const { gig } = found;
    const tables = mockDb().tables;
    const sessions = tables.perform_sessions
      .filter((s) => s.gig_id === gig.id && s.client_id === gig.client_id && s.mode === "perform")
      .sort((a, b) => Number(b.status === "ended") - Number(a.status === "ended") || String(b.started_at).localeCompare(String(a.started_at)));
    const session = sessions[0];
    const events = session
      ? sortRows(
          tables.perform_events.filter((e) => e.session_id === session.id && e.client_id === session.client_id && SHARED_EVENT_TYPES.has(String(e.type))),
          [
            { column: "at", ascending: true, nullsFirst: false },
            { column: "created_at", ascending: true, nullsFirst: false },
          ]
        )
      : [];
    const started = new Set(
      events.filter((e) => e.type === "track_started").map((e) => textOrNull(asObject(e.track)?.spotify_id) ?? textOrNull(e.spotify_id))
    );
    return {
      gig: pick(gig, ["name", "gig_date", "start_time", "end_time", "status", "mix_url"]),
      session: session
        ? {
            started_at: session.started_at,
            ended_at: session.ended_at ?? null,
            status: session.status,
            plan: (Array.isArray(session.plan) ? session.plan : [])
              .map((item) => textOrNull(asObject(item)?.spotify_id))
              .filter((id) => id != null && started.has(id)),
          }
        : null,
      events: events.map((e) => {
        const track = asObject(e.track);
        const payload = asObject(e.payload) ?? {};
        return {
          type: e.type,
          at: e.at,
          position: e.position ?? null,
          source: e.source,
          spotify_id: e.spotify_id ?? null,
          track: track && {
            spotify_id: textOrNull(track.spotify_id),
            name: textOrNull(track.name),
            artist: textOrNull(track.artist),
            image: textOrNull(track.image),
            bpm: numberOrNull(track.bpm),
            camelot_label: textOrNull(track.camelot_label),
            duration_ms: numberOrNull(track.duration_ms),
          },
          payload: { off_plan: textOrNull(payload.off_plan), request: Boolean(textOrNull(payload.request_id)) },
        };
      }),
    };
  },
  ...CLAIM_RPC,
  restore_backup_replace: (args: Row) => restoreBackupReplace((table) => new MockQuery(table), args),
  restore_backup_merge: (args: Row) => restoreBackupMerge((table) => new MockQuery(table), args),
  patch_taste_learned: patchTasteLearned,
  /**
   * One reaction change (What's Next's or Dig's), all or nothing (20261210020000_recs_record_reaction.sql): false,
   * changing nothing, unless the track's standing rows (`p_kinds` in `p_context`, and `p_gig_id`) are exactly
   * `p_standing` and (with `p_learned`) the taste is still at `p_taste_updated_at`.
   */
  recs_record_reaction({ p_client_id, p_context, p_gig_id, p_spotify_id, p_kinds, p_standing, p_row, p_learned, p_overflow, p_taste_updated_at }) {
    const db = mockDb();
    const kinds = new Set((p_kinds as unknown[] | null) ?? []);
    const standing = (row: Row) =>
      row.client_id === p_client_id &&
      row.context === p_context &&
      row.spotify_id === p_spotify_id &&
      (row.gig_id ?? null) === (p_gig_id ?? null) &&
      kinds.has(row.reaction);
    const ids = (list: unknown[]) => list.map(String).sort().join();
    if (ids(db.tables.track_reactions.filter(standing).map((row) => row.id)) !== ids((p_standing as unknown[] | null) ?? [])) return false;
    const profile = db.tables.taste_profiles.find((row) => row.client_id === p_client_id);
    if (p_learned != null && (profile?.updated_at ?? null) !== (p_taste_updated_at ?? null)) return false;

    const gone = new Set(((p_standing as unknown[] | null) ?? []).map(String));
    const reactions = db.tables.track_reactions.filter((row) => !gone.has(String(row.id)));
    if (p_row) {
      const row = p_row as Row;
      const { reaction, track_key, title, artist, track } = row;
      reactions.push(
        materializeRow(MOCK_TABLES.track_reactions, {
          client_id: p_client_id,
          gig_id: p_gig_id ?? null,
          context: p_context,
          spotify_id: p_spotify_id,
          reaction,
          track_key,
          title,
          artist,
          track: track ?? {},
        })
      );
    }
    let profiles = db.tables.taste_profiles;
    if (p_learned != null) {
      profiles = profile
        ? profiles.map((row) =>
            row === profile ? { ...row, learned: p_learned, learned_overflow: p_overflow ?? row.learned_overflow, updated_at: touchedAt(row.updated_at) } : row
          )
        : [...profiles, materializeRow(MOCK_TABLES.taste_profiles, { client_id: p_client_id, learned: p_learned, learned_overflow: p_overflow ?? undefined })];
    }
    db.tables = { ...db.tables, track_reactions: reactions, taste_profiles: profiles };
    markDirty();
    return true;
  },
};

function rpc(fn: string, args: Row = {}): PromiseLike<MockResult> {
  return Promise.resolve().then(async (): Promise<MockResult> => {
    const call = Object.hasOwn(RPC, fn) ? RPC[fn] : undefined;
    if (!call) {
      const error = {
        message: `Could not find the function public.${fn} in the schema cache`,
        code: "PGRST202",
        details: null,
        hint: null,
      };
      return { data: null, error, count: null, status: 404, statusText: STATUS_TEXT[404] };
    }
    try {
      return { data: wire(await call(args)), error: null, count: null, status: 200, statusText: STATUS_TEXT[200] };
    } catch (err) {
      // A function's own errors (RpcError, a 400 like PostgREST's) and a query's inside it (DbError, its status).
      if (err instanceof RpcError) {
        return { data: null, error: { message: err.message, code: err.code, details: null, hint: null }, count: null, status: 400, statusText: STATUS_TEXT[400] };
      }
      if (!(err instanceof DbError)) throw err;
      const error = { message: err.message, code: err.code, details: err.details, hint: null };
      return { data: null, error, count: null, status: err.status, statusText: STATUS_TEXT[err.status] };
    }
  });
}

const client = { from: (table: string) => new MockQuery(table), rpc };

/** The mock DB as a `SupabaseClient` (`from()` and `rpc()` for the functions in `RPC`). */
export function createMockSupabaseClient(): SupabaseClient {
  return client as unknown as SupabaseClient;
}
