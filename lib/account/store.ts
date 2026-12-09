/**
 * Accounts, the database half: the claim preview and the claim, through the
 * migration's security-definer functions (`account_claim_preview`,
 * `claim_client_data` in `20261209050000_accounts_claim.sql`), called with
 * the service key after the route verified the user. Mock mode answers from
 * `lib/mock/db/claim.ts` with the same rules. Server only.
 *
 * Until the owner applies the migration, both answer `needs_update` (logged
 * once) instead of failing.
 *
 * Key exports: `loadClaimPreview`, `claimClientData`, `AccountStoreResult`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { claimPreviewSchema, claimResultSchema, type ClaimMode, type ClaimPreview, type ClaimResult } from "@/lib/account/model";

export type AccountStoreResult<T> = { ok: true; value: T } | { ok: false; reason: "needs_update" | "failed"; message: string };

async function callRpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>, parse: (data: unknown) => T): Promise<AccountStoreResult<T>> {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (isMissingSchemaError(error)) {
      warnMissingSchemaOnce("accounts", error);
      return { ok: false, reason: "needs_update", message: "Accounts need the database update." };
    }
    console.error(`[accounts] ${fn} failed:`, error.message);
    return { ok: false, reason: "failed", message: "The database didn't answer. Try again." };
  }
  return { ok: true, value: parse(data) };
}

export const loadClaimPreview = (db: SupabaseClient, userId: string, clientId: string): Promise<AccountStoreResult<ClaimPreview>> =>
  callRpc(db, "account_claim_preview", { p_user_id: userId, p_client_id: clientId }, (data) => claimPreviewSchema.parse(data));

export const claimClientData = (db: SupabaseClient, userId: string, clientId: string, mode: ClaimMode): Promise<AccountStoreResult<ClaimResult>> =>
  callRpc(db, "claim_client_data", { p_user_id: userId, p_client_id: clientId, p_mode: mode }, (data) => claimResultSchema.parse(data));
