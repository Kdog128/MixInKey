/**
 * The claim key: proof that a request comes from the browser that holds a
 * visitor id, not from someone who only learned the id (code review pr31-3).
 *
 * Each browser makes a random key next to its visitor id
 * (`lib/visitor-claim-key.ts`) and registers its SHA-256 in
 * `visitor_claim_keys` (`20261211000000_visitor_claim_keys.sql`) the first time
 * it runs; the first registration for an id wins and is never replaced.
 * Claiming or merging an id (`/api/account/claim`) and the claim preview
 * (`/api/account`) send it as `x-claim-key`. The key never goes in a URL, and
 * only its hash is stored.
 *
 * Server only. Key exports: `CLAIM_KEY_HEADER`, `readClaimKey`,
 * `checkClaimKey`, `ClaimKeyCheck`.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";

export const CLAIM_KEY_HEADER = "x-claim-key";

/** Keys the browser makes: 32 random bytes, base64url (43 characters). */
const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

/** The request's claim key, or null when it sent none (or not one we make). */
export function readClaimKey(request: { headers: { get(name: string): string | null } }): string | null {
  const key = request.headers.get(CLAIM_KEY_HEADER)?.trim() ?? "";
  return KEY_RE.test(key) ? key : null;
}

const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");

export type ClaimKeyCheck =
  /** The key is the one registered for the id (or was registered just now, `register`). */
  | { ok: true; registered: boolean }
  /** No key sent, another key is registered, or (without `register`) none is yet. */
  | { ok: false; reason: "missing" | "mismatch" | "unregistered" }
  /** `visitor_claim_keys` isn't in the database yet, or it couldn't be read. */
  | { ok: false; reason: "needs_update" | "error"; message: string };

/**
 * Whether `key` is `visitorId`'s registered claim key. With `register`, an id
 * nobody registered yet takes this key (the first registration wins: a
 * concurrent one with another key makes this a `mismatch`).
 */
export async function checkClaimKey(
  db: Pick<SupabaseClient, "from">,
  visitorId: string,
  key: string | null,
  { register = false }: { register?: boolean } = {}
): Promise<ClaimKeyCheck> {
  if (!key) return { ok: false, reason: "missing" };
  const hash = hashOf(key);
  let registered = false;
  if (register) {
    const { data, error } = await db.from("visitor_claim_keys").upsert({ visitor_id: visitorId, key_hash: hash }, { onConflict: "visitor_id", ignoreDuplicates: true }).select("visitor_id");
    if (error) return failed(error);
    registered = (data ?? []).length > 0;
  }
  const { data, error } = await db.from("visitor_claim_keys").select("key_hash").eq("visitor_id", visitorId).maybeSingle();
  if (error) return failed(error);
  const stored = (data as { key_hash: string } | null)?.key_hash;
  if (!stored) return { ok: false, reason: "unregistered" };
  const same = stored.length === hash.length && timingSafeEqual(Buffer.from(stored), Buffer.from(hash));
  return same ? { ok: true, registered } : { ok: false, reason: "mismatch" };
}

function failed(error: { code?: string; message: string }): ClaimKeyCheck {
  if (!isMissingSchemaError(error)) return { ok: false, reason: "error", message: error.message };
  warnMissingSchemaOnce("accounts", error);
  return { ok: false, reason: "needs_update", message: "Accounts need the database update." };
}
