/**
 * Server-side data access for the public gigs feed (Phase 14). Owner calls
 * are scoped to one visitor's client_id (the routes use the service key,
 * which bypasses RLS, so every query here filters by client_id itself). The
 * public read looks the visitor up by feed token and returns only what
 * `buildGigFeed` puts in the feed.
 *
 * Errors are `GigStoreError`s (`lib/gigs/store.ts`): `needs_migration` when
 * the feed tables aren't in the database yet (logged once; gigs keep
 * working), `not_found`, or `db`.
 *
 * Used by `app/api/gig-feed`, `app/api/gigs/[id]/publication` and
 * `lib/gig-feed/serve.ts`. Key exports: `getFeed`, `saveFeed`,
 * `deleteFeed`, `getPublication`, `savePublication`, `deletePublication`,
 * `loadPublicFeed`, `feedUrls`, `tracklistUrl`.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { buildGigFeed, type FeedSource } from "@/lib/gig-feed/feed";
import type {
  FeedSettings,
  FeedSettingsInput,
  GigFeed,
  Publication,
  PublicationInput,
  PublishedGig,
} from "@/lib/gig-feed/model";
import { GigStoreError } from "@/lib/gigs/store";

type Db = Pick<SupabaseClient, "from">;
type DbError = { code?: string; message: string };
type Row = Record<string, unknown>;

export const FEED_NEEDS_MIGRATION_MESSAGE =
  "The public gigs feed needs a database update that hasn't been applied to this site yet. Your gigs keep working.";

function fail(error: DbError, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("gig-feed", error);
    throw new GigStoreError("needs_migration", FEED_NEEDS_MIGRATION_MESSAGE);
  }
  console.error(`[gig-feed] ${context} failed:`, error.message);
  throw new GigStoreError("db", error.message);
}

/** The feed's public URLs on this site. */
export function feedUrls(origin: string, token: string): { json_url: string; ical_url: string } {
  const base = `${origin}/feeds/${encodeURIComponent(token)}/gigs`;
  return { json_url: `${base}.json`, ical_url: `${base}.ics` };
}

/** Phase 6's shareable tracklist page for a `tracklist` share token. Change it here if that route moves. */
export function tracklistUrl(origin: string, token: string): string {
  return `${origin}/tracklist/${encodeURIComponent(token)}`;
}

const newToken = () => randomBytes(24).toString("base64url");

const toSettings = (row: Row, origin: string): FeedSettings => ({
  title: String(row.title ?? ""),
  ...feedUrls(origin, String(row.token)),
  created_at: String(row.created_at),
});

const toPublication = (row: Row): Publication => ({
  venue: (row.venue as string | null) ?? null,
  show_times: row.show_times !== false,
  flyer_url: (row.flyer_url as string | null) ?? null,
  tracklist_url: (row.tracklist_url as string | null) ?? null,
});

async function feedRow(db: Db, clientId: string): Promise<Row | null> {
  const { data, error } = await db.from("gig_feeds").select("token, title, created_at").eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load feed");
  return (data as Row | null) ?? null;
}

/** The visitor's feed (null when it's off) and the gigs on it, soonest first. */
export async function getFeed(
  db: Db,
  clientId: string,
  origin: string
): Promise<{ feed: FeedSettings | null; published: PublishedGig[] }> {
  const row = await feedRow(db, clientId);
  const { data, error } = await db
    .from("gig_publications")
    .select("gig_id, gigs(name, gig_date)")
    .eq("client_id", clientId);
  if (error) fail(error, "list publications");
  const published = ((data ?? []) as Row[])
    .map((p) => {
      const gig = p.gigs as { name: string; gig_date: string | null } | null;
      return { gig_id: String(p.gig_id), name: gig?.name ?? "", gig_date: gig?.gig_date ?? null };
    })
    .sort((a, b) => (a.gig_date ?? "9999").localeCompare(b.gig_date ?? "9999") || a.name.localeCompare(b.name));
  return { feed: row ? toSettings(row, origin) : null, published };
}

/**
 * Turns the feed on, renames it, or (`new_link`) replaces its token so the old
 * URLs stop working. A rename writes only the title, so it can't put back a
 * token that another tab replaced meanwhile.
 */
export async function saveFeed(db: Db, clientId: string, input: FeedSettingsInput, origin: string): Promise<FeedSettings> {
  const current = await feedRow(db, clientId);
  const change = !current || input.new_link ? { title: input.title, token: newToken() } : { title: input.title };
  const query = current
    ? db.from("gig_feeds").update(change).eq("client_id", clientId)
    : db.from("gig_feeds").upsert({ client_id: clientId, ...change }, { onConflict: "client_id" });
  const { data, error } = await query.select("token, title, created_at").single();
  if (error) fail(error, "save feed");
  return toSettings(data as Row, origin);
}

/** Turns the feed off: its URLs stop working. Which gigs are public is kept for next time. */
export async function deleteFeed(db: Db, clientId: string): Promise<void> {
  const { error } = await db.from("gig_feeds").delete().eq("client_id", clientId);
  if (error) fail(error, "delete feed");
}

async function assertOwnGig(db: Db, clientId: string, gigId: string): Promise<void> {
  const { data, error } = await db.from("gigs").select("id").eq("id", gigId).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load gig");
  if (!data) throw new GigStoreError("not_found", "Gig not found");
}

/** Live `tracklist` share tokens for these gigs, newest first per gig. */
async function sharedTracklists(db: Db, clientId: string, gigIds: string[], origin: string, now: Date): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (gigIds.length === 0) return urls;
  const { data, error } = await db
    .from("share_tokens")
    .select("token, gig_id, expires_at")
    .eq("client_id", clientId)
    .eq("scope", "tracklist")
    .is("revoked_at", null)
    .in("gig_id", gigIds)
    .order("created_at", { ascending: false });
  if (error) fail(error, "load tracklist links");
  for (const row of (data ?? []) as Row[]) {
    const gigId = String(row.gig_id);
    const expires = row.expires_at ? Date.parse(String(row.expires_at)) : Infinity;
    if (!urls.has(gigId) && expires > now.getTime()) urls.set(gigId, tracklistUrl(origin, String(row.token)));
  }
  return urls;
}

/** What the feed shows about one gig (null when it isn't public), and whether the feed is on. */
export async function getPublication(
  db: Db,
  clientId: string,
  gigId: string,
  origin: string
): Promise<{ publication: Publication | null; feed_on: boolean; shared_tracklist_url: string | null }> {
  await assertOwnGig(db, clientId, gigId);
  const { data, error } = await db.from("gig_publications").select("*").eq("gig_id", gigId).eq("client_id", clientId).maybeSingle();
  if (error) fail(error, "load publication");
  const feed = await feedRow(db, clientId);
  const shared = await sharedTracklists(db, clientId, [gigId], origin, new Date());
  return {
    publication: data ? toPublication(data as Row) : null,
    feed_on: feed != null,
    shared_tracklist_url: shared.get(gigId) ?? null,
  };
}

/** Puts the gig on the feed, or updates what the feed shows about it. */
export async function savePublication(db: Db, clientId: string, gigId: string, input: PublicationInput): Promise<Publication> {
  await assertOwnGig(db, clientId, gigId);
  const { data, error } = await db
    .from("gig_publications")
    .upsert({ gig_id: gigId, client_id: clientId, ...input }, { onConflict: "gig_id" })
    .select("*")
    .single();
  if (error) fail(error, "publish");
  return toPublication(data as Row);
}

/** Takes the gig off the feed. */
export async function deletePublication(db: Db, clientId: string, gigId: string): Promise<void> {
  await assertOwnGig(db, clientId, gigId);
  const { error } = await db.from("gig_publications").delete().eq("gig_id", gigId).eq("client_id", clientId);
  if (error) fail(error, "unpublish");
}

/** The public feed for a token, or null when no feed has it. */
export async function loadPublicFeed(db: Db, token: string, origin: string, now = new Date()): Promise<GigFeed | null> {
  const { data: feed, error } = await db.from("gig_feeds").select("client_id, title").eq("token", token).maybeSingle();
  if (error) fail(error, "load public feed");
  if (!feed) return null;
  const clientId = String((feed as Row).client_id);

  const { data, error: listError } = await db
    .from("gig_publications")
    .select("*, gigs(id, name, gig_date, start_time, end_time, timezone, mix_url, updated_at)")
    .eq("client_id", clientId);
  if (listError) fail(listError, "load public gigs");
  const rows = ((data ?? []) as Row[]).filter((row) => row.gigs);
  const shared = await sharedTracklists(db, clientId, rows.map((row) => String(row.gig_id)), origin, now);

  const sources: FeedSource[] = rows.map((row) => {
    const gig = row.gigs as Row;
    const hhmm = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 5) : null);
    return {
      gig: {
        id: String(gig.id),
        name: String(gig.name),
        gig_date: typeof gig.gig_date === "string" && gig.gig_date ? gig.gig_date.slice(0, 10) : null,
        start_time: hhmm(gig.start_time),
        end_time: hhmm(gig.end_time),
        timezone: (gig.timezone as string | null) || null,
        mix_url: (gig.mix_url as string | null) || null,
        updated_at: String(gig.updated_at),
      },
      publication: { ...toPublication(row), updated_at: String(row.updated_at) },
      sharedTracklistUrl: shared.get(String(row.gig_id)) ?? null,
    };
  });
  return buildGigFeed(sources, { title: String((feed as Row).title ?? ""), icalUrl: feedUrls(origin, token).ical_url, now });
}
