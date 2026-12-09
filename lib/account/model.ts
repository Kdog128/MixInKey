/**
 * Accounts, the shared half: what the account routes answer and what the
 * Settings card shows from it. Pure; client and server.
 *
 * Guest mode is the default: a visitor's data lives under the browser's
 * `client_id` (`lib/visitor-id.ts`). Signing in (Supabase Auth, behind
 * `ACCOUNTS`) lets the DJ **claim** that data once: the account's first
 * claimed visitor id becomes its canonical id. On another device the DJ
 * either **adopts** the canonical id (that device's guest data stays where
 * it was, and comes back on sign-out) or **merges** the device's guest data
 * into the account. The claim itself runs in Postgres
 * (`supabase/migrations/20261209046000_accounts_claim.sql`, emulated in mock
 * mode by `lib/mock/db/claim.ts`); this module only describes it.
 *
 * Key exports: `CLAIM_TABLES`, `ClaimCounts`, `ClaimMode`, `ClaimResult`,
 * `claimResultSchema`, `ClaimPreview`, `claimPreviewSchema`, `AccountStatus`,
 * `ClaimStep`, `claimStep`, `countsTotal`, `countsSummary`,
 * `ACCOUNT_RETURN_PARAM`, `AccountReturn`, `accountReturnMessage`.
 */
import { z } from "zod";
import { BACKUP_TABLES, TABLE_LABELS } from "@/lib/backup/format";

/**
 * Every per-visitor table a claim covers, in the order the preview lists
 * them: the backup's tables (`setlist_tracks` follow their set) plus the
 * share links, research jobs and Festival Match lookups, which aren't backed
 * up but belong to the visitor all the same.
 */
export const CLAIM_TABLES = [...BACKUP_TABLES, "share_tokens", "research_runs", "festival_lookups"] as const;
/** Bookkeeping rows a DJ doesn't think of as their data (moved, but not counted in previews). */
const BOOKKEEPING: ReadonlySet<ClaimTable> = new Set(["share_tokens", "research_runs", "festival_lookups"]);
export type ClaimTable = (typeof CLAIM_TABLES)[number];

/** Rows per table (tables the database didn't report count as 0). */
export type ClaimCounts = Partial<Record<ClaimTable, number>>;

const counts = z.record(z.string(), z.coerce.number().int().min(0)).transform((value) => value as ClaimCounts);

/** `claim` links (first claim) or asks; `merge` moves this device's rows into the account. Adopting needs no claim at all. */
export type ClaimMode = "claim" | "merge";

export const claimResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.enum(["claimed", "merged", "already"]),
    mode: z.enum(["claim", "merge"]),
    canonical_client_id: z.string(),
    moved: counts,
    kept: counts,
    claimed_at: z.string(),
  }),
  z.object({ status: z.literal("needs_merge"), canonical_client_id: z.string() }),
  z.object({ status: z.literal("taken") }),
]);
export type ClaimResult = z.infer<typeof claimResultSchema>;

export const claimPreviewSchema = z.object({
  /** The account's canonical visitor id, once it has claimed one. */
  canonical_client_id: z.string().nullable(),
  /** This device's visitor id: unclaimed (null), claimed by this account, or by another one. */
  claim: z
    .union([
      z.object({ mine: z.literal(true), mode: z.enum(["claim", "merge"]), canonical_client_id: z.string(), claimed_at: z.string() }),
      z.object({ mine: z.literal(false) }),
    ])
    .nullable(),
  /** Rows under this device's visitor id while it's unclaimed. */
  device: counts.nullable(),
  /** Rows under the account's canonical id. */
  account: counts.nullable(),
});
export type ClaimPreview = z.infer<typeof claimPreviewSchema>;

/** `GET /api/account`. */
export interface AccountStatus {
  /** The `ACCOUNTS` flag (on in mock mode unless `ACCOUNTS=0`). */
  enabled: boolean;
  /** Env var names still needed (never values). */
  missing: string[];
  mock: boolean;
  /** OAuth providers offered next to the email link (Supabase provider ids). */
  providers: string[];
  user: { id: string; email: string | null } | null;
  /** The claim tables aren't in this database yet (migration not applied). */
  needs_update: boolean;
  /** Null when signed out or `needs_update`. */
  preview: ClaimPreview | null;
  /**
   * This browser's visitor id belongs to an account the request isn't signed
   * in as, so the other routes refuse it (`lib/account/visitor.ts`).
   */
  locked: boolean;
}

/**
 * What the Settings card offers for this device:
 * - `claim`: the account has no data yet; claim this device's (preview + confirm).
 * - `choose`: the account has data and so does this device: merge it in, or switch to the account's.
 * - `adopt`: the account has data, this device has none: switch to the account's.
 * - `linked`: this device already uses the account's id.
 * - `merged`: this device's data was merged; it should switch to the canonical id.
 * - `taken`: another account claimed this device's data.
 */
export type ClaimStep =
  | { kind: "claim"; device: ClaimCounts }
  | { kind: "choose"; device: ClaimCounts; account: ClaimCounts; canonical: string }
  | { kind: "adopt"; account: ClaimCounts; canonical: string }
  | { kind: "linked"; account: ClaimCounts }
  | { kind: "merged"; canonical: string }
  | { kind: "taken" };

export const countsTotal = (value: ClaimCounts | null | undefined) =>
  CLAIM_TABLES.reduce((sum, table) => sum + (BOOKKEEPING.has(table) ? 0 : (value?.[table] ?? 0)), 0);

/** The step for a signed-in visitor whose browser uses `clientId`. */
export function claimStep(preview: ClaimPreview, clientId: string): ClaimStep {
  const canonical = preview.canonical_client_id;
  if (canonical && canonical === clientId) return { kind: "linked", account: preview.account ?? {} };
  if (preview.claim?.mine === false) return { kind: "taken" };
  if (preview.claim?.mine) return { kind: "merged", canonical: preview.claim.canonical_client_id };
  const device = preview.device ?? {};
  if (!canonical) return { kind: "claim", device };
  const account = preview.account ?? {};
  return countsTotal(device) > 0 ? { kind: "choose", device, account, canonical } : { kind: "adopt", account, canonical };
}

const SUMMARY_TABLES = ["gigs", "setlists", "gig_pool_tracks", "favorites", "track_reactions", "perform_sessions", "comparison_history"] as const;

/** "3 gigs, 2 sets, 41 pool tracks and 5 favorites" — the tables a DJ recognises, non-zero only; "nothing yet" when empty. */
export function countsSummary(value: ClaimCounts | null | undefined): string {
  const parts = SUMMARY_TABLES.flatMap((table) => {
    const n = value?.[table] ?? 0;
    return n > 0 ? [`${n} ${TABLE_LABELS[table][n === 1 ? 0 : 1]}`] : [];
  });
  if ((value?.taste_profiles ?? 0) > 0) parts.push("your taste profile");
  if (parts.length === 0) return "nothing yet";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** The query parameter the sign-in callback lands back with. */
export const ACCOUNT_RETURN_PARAM = "account";
export type AccountReturn = "signed_in" | "denied" | "state" | "failed";

export function accountReturnMessage(value: string | null): { title: string; description?: string; variant?: "destructive" } | null {
  switch (value) {
    case "signed_in":
      return { title: "Signed in", description: "Your account is ready. Choose what happens to this browser’s data below." };
    case "denied":
      return { title: "Sign-in cancelled", variant: "destructive" };
    case "state":
      return { title: "That sign-in link expired", description: "Links work once, in the browser that asked for them. Send a new one.", variant: "destructive" };
    case "failed":
      return { title: "Couldn’t sign you in", description: "Try again in a minute.", variant: "destructive" };
    default:
      return null;
  }
}
