/**
 * The public share pages' data (Phase 6), pure: what a stranger with a link
 * sees. Client and server.
 *
 * - **Tracklist** (`/t/<token>`, 1001Tracklists-style): `tracklistView` turns
 *   `shared_tracklist(token)`'s JSON (20261209040000_review_share.sql — the
 *   gig's public fields and the played set's `track_started` / `back` /
 *   `session_ended` events) into numbered rows through `readSetLog`: when
 *   each track started from the top of the set ("0:00", "1:02:03"), artwork,
 *   title, artist, BPM, Camelot + musical key, the mix badge into it from the
 *   track before (`lib/mix-badges.ts`) and whether it was off-plan or a guest
 *   request. Plus the set's length and the mix player when the DJ added a
 *   SoundCloud or Mixcloud link.
 * - **Pool** (`/s/<token>`): `poolShareView` keeps `shared_gig(token)`'s
 *   name, date and pool rows (artwork, BPM, key, and the SoundCloud/Hypeddit
 *   pages among their sources, checked by `lib/track-links.ts`; never the
 *   other sources) — not the brief.
 * - The mix player comes from `gigs.mix_url` through `lib/mix-embed.ts`.
 *
 * The URL shapes `/t/<token>` and `/s/<token>` are stable: Phase 14's public
 * gigs feed links to the tracklist. Used by `app/api/share/[token]`,
 * `components/share/` and `lib/review/share-store.ts`. Key exports: `tracklistView`,
 * `poolShareView`, `SharedTracklistRow`,
 * `SharedPoolRow`, `TracklistView`, `TracklistTrack`, `PoolShareView`,
 * `PoolShareTrack`, `ShareView`, `SHARE_GONE_MESSAGE`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import { mixBadge, type MixBadge } from "@/lib/mix-badges";
import { mixEmbed, type MixEmbed } from "@/lib/mix-embed";
import type { TrackSnapshot } from "@/lib/perform/model";
import { formatDuration } from "@/lib/perform/timing";
import { readSetLog, type LogEvent, type PlayedSource } from "@/lib/review/log";
import { trackLinks, type TrackLinks } from "@/lib/track-links";

/** What a stranger sees for a revoked, expired or unknown link. */
export const SHARE_GONE_MESSAGE = "This link was turned off or never existed.";

// ─── Tracklist ──────────────────────────────────────────────────────────────

/** `shared_tracklist(token)` as the database returns it. */
export interface SharedTracklistRow {
  gig: { name: string; gig_date: string | null; start_time: string | null; end_time: string | null; status: string; mix_url: string | null };
  session: { started_at: string; ended_at: string | null; status: string; plan: (string | null)[] } | null;
  events: {
    type: string;
    at: string;
    position: number | null;
    source: string | null;
    spotify_id: string | null;
    track: Partial<Record<keyof TrackSnapshot, unknown>> | null;
    payload: { off_plan: string | null; request: boolean } | null;
  }[];
}

export interface TracklistTrack {
  /** 1-based. */
  number: number;
  /** Ms from the set's first track, and the same as "0:00" / "1:02:03". */
  offset_ms: number;
  timestamp: string;
  title: string;
  artist: string;
  artwork_url: string | null;
  bpm: number | null;
  camelot: string | null;
  /** e.g. "Am", from the Camelot label. */
  musical_key: string | null;
  source: PlayedSource;
  /** The mix into this track from the one before (null for the first, or without BPM/key). */
  transition: MixBadge | null;
}

export interface TracklistView {
  gig: { name: string; gig_date: string | null; start_time: string | null; end_time: string | null; status: string };
  mix: MixEmbed | null;
  /** Null until the gig has a Perform-mode set. */
  set: { started_at: string; ended_at: string | null; live: boolean; length_ms: number; length: string } | null;
  tracks: TracklistTrack[];
}

const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function snapshot(track: SharedTracklistRow["events"][number]["track"], fallbackId: string | null): TrackSnapshot | null {
  if (!track) return null;
  return {
    spotify_id: str(track.spotify_id) ?? fallbackId ?? "",
    name: str(track.name) ?? "Unknown track",
    artist: str(track.artist) ?? "",
    image: str(track.image),
    bpm: num(track.bpm),
    camelot_label: str(track.camelot_label),
    duration_ms: num(track.duration_ms),
  };
}

const planStub = (spotify_id: string): TrackSnapshot => ({ spotify_id, name: "", artist: "", image: null, bpm: null, camelot_label: null, duration_ms: null });

/** The public tracklist from `shared_tracklist`'s JSON. */
export function tracklistView(row: SharedTracklistRow): TracklistView {
  const { gig, session } = row;
  const events: LogEvent[] = row.events.map((event, i) => ({
    type: event.type,
    at: event.at,
    position: event.position,
    source: event.source,
    spotify_id: event.spotify_id,
    track: snapshot(event.track, event.spotify_id),
    // readSetLog only needs to know a request was answered, not which one.
    payload: { off_plan: event.payload?.off_plan ?? null, request_id: event.payload?.request ? `request-${i}` : null },
  }));
  const log = session ? readSetLog({ plan: session.plan.filter((id): id is string => Boolean(id)).map(planStub), ended_at: session.ended_at }, events) : null;
  const tracks = (log?.played ?? []).map((played, i, all): TracklistTrack => {
    const key = played.track.camelot_label ? parseMusicalKeyString(played.track.camelot_label) : null;
    return {
      number: i + 1,
      offset_ms: played.offset,
      timestamp: formatDuration(played.offset),
      title: played.track.name,
      artist: played.track.artist,
      artwork_url: played.track.image,
      bpm: played.track.bpm,
      camelot: key?.label ?? played.track.camelot_label,
      musical_key: key?.musicalKey ?? null,
      source: played.source,
      transition: i > 0 ? mixBadge(all[i - 1].track, played.track) : null,
    };
  });
  const lengthMs = log?.played.reduce((sum, p) => sum + p.ms, 0) ?? 0;
  return {
    gig: { name: gig.name, gig_date: gig.gig_date, start_time: gig.start_time, end_time: gig.end_time, status: gig.status },
    mix: mixEmbed(gig.mix_url),
    set: session ? { started_at: session.started_at, ended_at: session.ended_at, live: session.status !== "ended", length_ms: lengthMs, length: formatDuration(lengthMs) } : null,
    tracks,
  };
}

// ─── Pool ───────────────────────────────────────────────────────────────────

/** `shared_gig(token)` as the database returns it (only the fields the page reads). */
export interface SharedPoolRow {
  scope: string;
  gig: { name: string; gig_date: string | null; status: string };
  pool: {
    position: number | null;
    title: string;
    artist: string;
    mix: string | null;
    bpm: number | null;
    musical_key: string | null;
    camelot: string | null;
    genres: string[] | null;
    artwork_url: string | null;
    is_wildcard: boolean | null;
    sources?: unknown;
  }[];
}

export interface PoolShareTrack {
  number: number;
  title: string;
  artist: string;
  mix: string | null;
  artwork_url: string | null;
  bpm: number | null;
  camelot: string | null;
  musical_key: string | null;
  genres: string[];
  /** SoundCloud/Hypeddit pages only. */
  links: TrackLinks;
}

export interface PoolShareView {
  gig: { name: string; gig_date: string | null };
  tracks: PoolShareTrack[];
}

/** The public pool from `shared_gig`'s JSON: name, date and tracks — not the brief. */
export function poolShareView(row: SharedPoolRow): PoolShareView {
  return {
    gig: { name: row.gig.name, gig_date: row.gig.gig_date },
    tracks: row.pool.map((track, i) => {
      const key = parseMusicalKeyString(track.camelot ?? "") ?? parseMusicalKeyString(track.musical_key ?? "");
      return {
        number: i + 1,
        title: track.title,
        artist: track.artist,
        mix: str(track.mix),
        artwork_url: str(track.artwork_url),
        bpm: num(track.bpm),
        camelot: key?.label ?? str(track.camelot),
        musical_key: key?.musicalKey ?? str(track.musical_key),
        genres: Array.isArray(track.genres) ? track.genres.slice(0, 3) : [],
        links: trackLinks(track.sources),
      };
    }),
  };
}

/** `GET /api/share/<token>`'s answer. */
export type ShareView = { kind: "tracklist"; tracklist: TracklistView } | { kind: "pool"; pool: PoolShareView };
