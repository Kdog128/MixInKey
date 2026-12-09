/**
 * Recognises "this table/column/function isn't in the database yet" errors,
 * so features backed by an unapplied migration degrade to a clear "needs the
 * database update" state instead of failing.
 *
 * Production migrations are applied by hand after review, so new tables can
 * be missing for a while. PostgREST reports that as 42P01/42703 (Postgres) or
 * PGRST202/PGRST204/PGRST205 (not in its schema cache); the mock DB uses the
 * Postgres codes.
 *
 * Used by `lib/gigs/store.ts` and `lib/dig/store.ts`. Key exports: `isMissingSchemaError`,
 * `warnMissingSchemaOnce`.
 */

const MISSING_SCHEMA_CODES = new Set(["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"]);

export function isMissingSchemaError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code && MISSING_SCHEMA_CODES.has(error.code)) return true;
  return /does not exist|schema cache/i.test(error.message ?? "");
}

const warned = new Set<string>();

/** Logs once per process and feature, so a missing migration doesn't flood the logs. */
export function warnMissingSchemaOnce(feature: string, error: { message?: string | null }): void {
  if (warned.has(feature)) return;
  warned.add(feature);
  console.warn(`[${feature}] Database update needed (${error.message ?? "missing table"}). Apply the migrations in supabase/migrations.`);
}
