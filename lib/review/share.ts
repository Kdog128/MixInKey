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
 *   name, date and pool rows (artwork, BPM, key) — not the brief.
 * - **Mix links** (`gigs.mix_url`): `mixEmbed` accepts only `https` links to
 *   a SoundCloud track or playlist (`soundcloud.com`, `www.` or `m.`; not the
 *   `on.soundcloud.com` short links, which the widget can't play — paste the
 *   full link) or a Mixcloud show (`mixcloud.com`, `www.` or `m.`), without
 *   credentials or a port, and returns the providers' official embed player
 *   (`w.soundcloud.com/player/?url=…`, `player-widget.mixcloud.com/widget/
 *   iframe/?feed=…`). Anything else is null; `mixUrlSchema` turns that into
 *   a validation error for the gig routes.
 *
 * The URL shapes `/t/<token>` and `/s/<token>` are stable: Phase 14's public
 * gigs feed links to the tracklist. Used by `app/api/share/[token]`,
 * `components/share/` and the gig routes. Key exports: `tracklistView`,
 * `poolShareView`, `mixEmbed`, `mixUrlSchema`, `SharedTracklistRow`,
 * `SharedPoolRow`, `TracklistView`, `TracklistTrack`, `PoolShareView`,
 * `PoolShareTrack`, `MixEmbed`, `ShareView`, `SHARE_GONE_MESSAGE`.
 */
import { z } from "zod";
import { parseMusicalKeyString } from "@/lib/camelot";
import { mixBadge, type MixBadge } from "@/lib/mix-badges";
import type { TrackSnapshot } from "@/lib/perform/model";
import { formatDuration } from "@/lib/perform/timing";
import { readSetLog, type LogEvent, type PlayedSource } from "@/lib/review/log";

/** What a stranger sees for a revoked, expired or unknown link. */
export const SHARE_GONE_MESSAGE = "This link was turned off or never existed.";

// ─── Mix links ──────────────────────────────────────────────────────────────

export interface MixEmbed {
  provider: "soundcloud" | "mixcloud";
  /** The link as the DJ's listeners should open it (canonical host). */
  url: string;
  /** The provider's official embed player. */
  embed_url: string;
  /** The player's height in px. */
  height: number;
}

const PROVIDERS = {
  soundcloud: { hosts: ["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"], canonical: "soundcloud.com" },
  mixcloud: { hosts: ["mixcloud.com", "www.mixcloud.com", "m.mixcloud.com"], canonical: "www.mixcloud.com" },
} as const;

const SEGMENT = /^[A-Za-z0-9_.~%-]+$/;

/** The official embed for a SoundCloud or Mixcloud link, or null for anything else. */
export function mixEmbed(input: string | null | undefined): MixEmbed | null {
  let url: URL;
  try {
    url = new URL((input ?? "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const provider = (Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[]).find((name) => (PROVIDERS[name].hosts as readonly string[]).includes(host));
  if (!provider) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length < 2 || segments.length > 3 || !segments.every((s) => SEGMENT.test(s))) return null;
  const path = `/${segments.join("/")}`;

  if (provider === "soundcloud") {
    // A track (/artist/track) or a playlist (/artist/sets/name).
    if (segments.length === 3 && segments[1] !== "sets") return null;
    const canonical = `https://soundcloud.com${path}`;
    const params = new URLSearchParams({ url: canonical, color: "#a855f7", auto_play: "false", hide_related: "true", show_comments: "false", show_user: "true", show_reposts: "false", visual: "false" });
    return { provider, url: canonical, embed_url: `https://w.soundcloud.com/player/?${params}`, height: 166 };
  }
  // A Mixcloud show: /user/show/.
  if (segments.length !== 2) return null;
  const feed = `${path}/`;
  const canonical = `https://www.mixcloud.com${feed}`;
  const params = new URLSearchParams({ hide_cover: "1", feed });
  return { provider, url: canonical, embed_url: `https://player-widget.mixcloud.com/widget/iframe/?${params}`, height: 120 };
}

/** A mix link field: empty clears it, otherwise it must be a SoundCloud or Mixcloud link (stored canonical). */
export const mixUrlSchema = z
  .string()
  .trim()
  .max(500)
  .transform((value, ctx) => {
    if (!value) return null;
    const embed = mixEmbed(value);
    if (!embed) {
      ctx.addIssue({ code: "custom", message: "Use a full https link to a SoundCloud track or set, or a Mixcloud show." });
      return z.NEVER;
    }
    return embed.url;
  });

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
      };
    }),
  };
}

/** `GET /api/share/<token>`'s answer. */
export type ShareView = { kind: "tracklist"; tracklist: TracklistView } | { kind: "pool"; pool: PoolShareView };
