/**
 * Mock mode's emulation of the accounts migration's functions
 * (`supabase/migrations/20261209046000_accounts_claim.sql`, with the phases
 * 10–18 tables from `20261209080000_accounts_claim_phases_10_18.sql`):
 * `client_data_counts`, `account_claim_preview` and `claim_client_data`,
 * with the same answers and the same rules — first claim links without
 * moving, a repeat is 'already' with the recorded result, another account
 * gets 'taken', a second device gets 'needs_merge' until it merges, and a
 * merge re-keys `client_id` on every per-visitor table while the account's
 * favorites, taste profile and public feed win over the device's duplicates
 * (kept, not deleted), as do seeded residencies the account already has (the
 * moved gigs point at the account's copy).
 *
 * Postgres serialises claims with advisory locks; here each call runs to the
 * end synchronously on one thread, which gives the same guarantee: two
 * claims can't interleave. Bad input throws `RpcError` (22023), which the
 * mock client turns into a PostgREST-style error.
 *
 * Used by `lib/mock/db/client.ts` (`RPC`). Key exports: `CLAIM_RPC`, `RpcError`.
 */
import { ensureClientSeeded, markDirty, mockDb } from "@/lib/mock/db/store";
import type { MockTables, Row, TableName } from "@/lib/mock/db/schema";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Tables moved by rewriting client_id (favorites, taste_profiles, gig_feeds and venues have their own rules; setlist_tracks follow their set). */
const MOVED_TABLES = [
  "gigs", "setlists", "comparison_history", "gig_pool_tracks", "gig_bench_tracks", "track_reactions",
  "perform_sessions", "perform_events", "guest_requests", "share_tokens", "research_runs", "festival_lookups",
  "gig_publications",
] as const satisfies readonly TableName[];

const COUNTED_TABLES = [
  "gigs", "setlists", "favorites", "comparison_history", "gig_pool_tracks", "gig_bench_tracks", "track_reactions",
  "taste_profiles", "perform_sessions", "perform_events", "guest_requests", "share_tokens", "research_runs", "festival_lookups",
  "gig_feeds", "gig_publications", "venues",
] as const satisfies readonly TableName[];

/**
 * Per-visitor tables that may not be in this branch's mock schema yet
 * (`mashup_ideas` arrives with Phase 16): counted and moved when present,
 * like the migration's `to_regclass` checks.
 */
const OPTIONAL_TABLES = ["mashup_ideas"] as const;
const optional = (tables: MockTables, name: string) => (tables as unknown as Record<string, Row[] | undefined>)[name];

export class RpcError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

function counts(tables: MockTables, clientId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const table of COUNTED_TABLES) out[table] = tables[table].filter((row) => row.client_id === clientId).length;
  for (const name of OPTIONAL_TABLES) {
    const rows = optional(tables, name);
    if (rows) out[name] = rows.filter((row) => row.client_id === clientId).length;
  }
  const sets = new Set(tables.setlists.filter((s) => s.client_id === clientId).map((s) => s.id));
  out.setlist_tracks = tables.setlist_tracks.filter((t) => sets.has(t.setlist_id)).length;
  return out;
}

const claimJson = (claim: Row, status: string) => ({
  status,
  mode: claim.mode,
  canonical_client_id: claim.canonical_client_id,
  moved: claim.moved,
  kept: claim.kept,
  claimed_at: claim.claimed_at,
});

function seeded(clientId: string): MockTables {
  ensureClientSeeded(clientId);
  return mockDb().tables;
}

export const CLAIM_RPC: Record<string, (args: Row) => unknown> = {
  client_data_counts({ p_client_id }) {
    return counts(seeded(String(p_client_id)), String(p_client_id));
  },

  account_claim_preview({ p_user_id, p_client_id }) {
    const clientId = String(p_client_id);
    const tables = seeded(clientId);
    const canonical = tables.account_links.find((l) => l.user_id === p_user_id)?.client_id as string | undefined;
    const claimed = tables.client_claims.find((c) => c.client_id === clientId);
    return {
      canonical_client_id: canonical ?? null,
      claim: !claimed
        ? null
        : claimed.user_id === p_user_id
          ? { mine: true, mode: claimed.mode, canonical_client_id: claimed.canonical_client_id, claimed_at: claimed.claimed_at }
          : { mine: false },
      device: claimed ? null : counts(tables, clientId),
      account: canonical ? counts(seeded(canonical), canonical) : null,
    };
  },

  claim_client_data({ p_user_id, p_client_id, p_mode = "claim" }) {
    if (typeof p_user_id !== "string" || !UUID_RE.test(p_user_id) || typeof p_client_id !== "string" || !UUID_RE.test(p_client_id)) {
      throw new RpcError("22023", "claim_client_data: a user id and a visitor id (uuid) are required");
    }
    if (p_mode !== "claim" && p_mode !== "merge") throw new RpcError("22023", "claim_client_data: mode must be claim or merge");
    const db = mockDb();
    seeded(p_client_id);

    const existing = db.tables.client_claims.find((c) => c.client_id === p_client_id);
    if (existing) return existing.user_id === p_user_id ? claimJson(existing, "already") : { status: "taken" };

    const stamp = new Date().toISOString();
    const canonical = db.tables.account_links.find((l) => l.user_id === p_user_id)?.client_id as string | undefined;
    if (!canonical) {
      const claim = { client_id: p_client_id, user_id: p_user_id, canonical_client_id: p_client_id, mode: "claim", moved: counts(db.tables, p_client_id), kept: {}, claimed_at: stamp };
      db.tables = {
        ...db.tables,
        account_links: [...db.tables.account_links, { user_id: p_user_id, client_id: p_client_id, created_at: stamp }],
        client_claims: [...db.tables.client_claims, claim],
      };
      markDirty();
      return claimJson(claim, "claimed");
    }
    if (p_mode === "claim") return { status: "needs_merge", canonical_client_id: canonical };

    seeded(canonical);
    const tables: MockTables = { ...db.tables };
    const moved: Record<string, number> = {};
    const kept: Record<string, number> = {};
    const rekey = (row: Row): Row => ({ ...row, client_id: canonical });

    const owned = new Set(tables.favorites.filter((f) => f.client_id === canonical).map((f) => f.spotify_id));
    const isDuplicate = (f: Row) => f.client_id === p_client_id && owned.has(f.spotify_id);
    kept.favorites = tables.favorites.filter(isDuplicate).length;
    moved.favorites = tables.favorites.filter((f) => f.client_id === p_client_id && !owned.has(f.spotify_id)).length;
    tables.favorites = tables.favorites.map((f) => (f.client_id === p_client_id && !isDuplicate(f) ? rekey(f) : f));

    const accountHasTaste = tables.taste_profiles.some((t) => t.client_id === canonical);
    const deviceTaste = tables.taste_profiles.filter((t) => t.client_id === p_client_id).length;
    if (accountHasTaste) {
      kept.taste_profiles = deviceTaste;
      moved.taste_profiles = 0;
    } else {
      moved.taste_profiles = deviceTaste;
      tables.taste_profiles = tables.taste_profiles.map((t) => (t.client_id === p_client_id ? rekey(t) : t));
    }

    moved.setlist_tracks = counts(tables, p_client_id).setlist_tracks;
    for (const table of MOVED_TABLES) {
      moved[table] = tables[table].filter((row) => row.client_id === p_client_id).length;
      tables[table] = tables[table].map((row) => (row.client_id === p_client_id ? rekey(row) : row));
    }
    for (const name of OPTIONAL_TABLES) {
      const rows = optional(tables, name);
      if (!rows) continue;
      moved[name] = rows.filter((row) => row.client_id === p_client_id).length;
      (tables as unknown as Record<string, Row[]>)[name] = rows.map((row) => (row.client_id === p_client_id ? rekey(row) : row));
    }

    // One public feed per visitor: the account's wins.
    const deviceFeeds = tables.gig_feeds.filter((f) => f.client_id === p_client_id).length;
    if (tables.gig_feeds.some((f) => f.client_id === canonical)) {
      kept.gig_feeds = deviceFeeds;
      moved.gig_feeds = 0;
    } else {
      moved.gig_feeds = deviceFeeds;
      tables.gig_feeds = tables.gig_feeds.map((f) => (f.client_id === p_client_id ? rekey(f) : f));
    }

    // Seeded residencies the account already has stay behind; moved gigs point at the account's copy.
    const accountSeeded = new Map(tables.venues.filter((v) => v.client_id === canonical && v.seed_key).map((v) => [v.seed_key, v.id]));
    const replaced = new Map(
      tables.venues.filter((v) => v.client_id === p_client_id && v.seed_key && accountSeeded.has(v.seed_key)).map((v) => [v.id, accountSeeded.get(v.seed_key)])
    );
    tables.gigs = tables.gigs.map((g) => (g.client_id === canonical && replaced.has(g.venue_id) ? { ...g, venue_id: replaced.get(g.venue_id) } : g));
    kept.venues = replaced.size;
    moved.venues = tables.venues.filter((v) => v.client_id === p_client_id && !replaced.has(v.id)).length;
    tables.venues = tables.venues.map((v) => (v.client_id === p_client_id && !replaced.has(v.id) ? rekey(v) : v));

    const claim = { client_id: p_client_id, user_id: p_user_id, canonical_client_id: canonical, mode: "merge", moved, kept, claimed_at: stamp };
    tables.client_claims = [...tables.client_claims, claim];
    db.tables = tables;
    markDirty();
    return claimJson(claim, "merged");
  },
};
