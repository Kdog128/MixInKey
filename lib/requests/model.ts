/**
 * Guest requests and party-playlist suggestions: the shapes shared by the
 * public guest pages (`/request/<token>`, `/party/<token>`), their routes
 * (`app/api/guest/[token]/**`), the DJ's request queue (Perform mode, Chill
 * mode) and the gig page's moderation queue.
 *
 * Rows live in `guest_requests` (Phase 1): `kind` `request` (QR, during a
 * perform or Chill session, token scope `requests`) or `collab` (the party
 * playlist, ahead of a gig, token scope `collab`). Guests are anonymous;
 * their rows are written by the server under the DJ's client_id.
 *
 * Key exports: `GuestTrack`, `GuestRequest`, `GuestKind`, `RequestStatus`,
 * `guestSubmitSchema`, `GuestSubmit`, `GuestSubmitInput`, `reactSchema`, `decideSchema`, `nowPlayingSchema`,
 * `REACTIONS`, `ReactionKind`, `ReactionCounts`, `EMPTY_COUNTS`,
 * `GuestView`, `REQUEST_COLUMNS`, `toGuestRequest`, `guestMediaUrl`, `GUEST_NAME_MAX`, `MESSAGE_MAX`.
 */
import { z } from "zod";
import { trackSnapshotSchema } from "@/lib/perform/model";
import type { SetlistTrack } from "@/lib/setlist";

export type GuestKind = "request" | "collab";
export type RequestStatus = "pending" | "accepted" | "dismissed" | "played";

/** A requested track as it joins a set: a set row without its position. */
export type GuestTrack = Omit<SetlistTrack, "position"> & { preview_url: string | null };

export interface GuestRequest {
  id: string;
  kind: GuestKind;
  status: RequestStatus;
  track: GuestTrack;
  guest_name: string | null;
  message: string | null;
  created_at: string;
  decided_at: string | null;
  score: number | null;
}

export const GUEST_NAME_MAX = 40;
export const MESSAGE_MAX = 140;

const text = (max: number) => z.string().trim().max(max);

/** Hosts the guest search's artwork and previews come from: Spotify, iTunes, Deezer. */
const MEDIA_HOSTS = ["scdn.co", "spotifycdn.com", "mzstatic.com", "itunes.apple.com", "dzcdn.net"];
/** Mock mode's same-origin covers and previews. */
const MOCK_MEDIA = /^\/api\/mock\/(artwork|audio)\/[\w.%-]+(\?[\w=&.-]*)?$/;

/**
 * A guest-sent artwork or preview URL the DJ's browser may load (the request
 * queue shows it; party approve copies it into the pool): https on a known
 * media host, or mock mode's own media. Anything else is dropped, so a guest
 * can't make the DJ's browser fetch a URL of their choosing.
 */
export function guestMediaUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (MOCK_MEDIA.test(value)) return value;
  try {
    const url = new URL(value);
    const known = MEDIA_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
    return url.protocol === "https:" && !url.username && !url.password && known ? value : null;
  } catch {
    return null;
  }
}

const mediaUrl = z.string().max(2000).nullable().default(null).transform(guestMediaUrl);

/** What a guest sends: the search result they picked, and optionally who they are and a word for the DJ. */
export const guestSubmitSchema = z
  .object({
    track: z.object({
      id: text(120).min(1),
      name: text(300).min(1),
      artist: text(300).min(1),
      album: text(300).default(""),
      image: mediaUrl,
      preview_url: mediaUrl,
      duration_ms: z.number().int().min(0).max(4 * 60 * 60_000).default(0),
      isrc: text(20).nullable().default(null),
      release_date: text(10).nullable().default(null),
    }),
    guest_name: text(GUEST_NAME_MAX).optional().transform((v) => v || null),
    message: text(MESSAGE_MAX).optional().transform((v) => v || null),
  })
  .strict();

export type GuestSubmit = z.infer<typeof guestSubmitSchema>;
/** What a guest's page sends (before the schema's defaults). */
export type GuestSubmitInput = z.input<typeof guestSubmitSchema>;

export const REACTIONS = [
  { kind: "fire", emoji: "🔥", label: "Fire" },
  { kind: "ice", emoji: "❄️", label: "Cold" },
  { kind: "hands", emoji: "🙌", label: "Hands up" },
] as const;

export type ReactionKind = (typeof REACTIONS)[number]["kind"];
export type ReactionCounts = Record<ReactionKind, number>;
export const EMPTY_COUNTS: ReactionCounts = { fire: 0, ice: 0, hands: 0 };

/** Taps a guest's page batches into one send (each at most `MAX_TAPS_PER_SEND`). */
export const MAX_TAPS_PER_SEND = 5;

const tapCount = z.number().int().min(0).max(MAX_TAPS_PER_SEND).default(0);

export const reactSchema = z
  .object({
    counts: z.object({ fire: tapCount, ice: tapCount, hands: tapCount }).strict(),
    /** The track the taps were for, as the guest's page saw it; a batch for a track that has ended is dropped. */
    position: z.number().int().min(0).max(999).nullable().optional(),
  })
  .strict()
  .refine(({ counts }) => counts.fire + counts.ice + counts.hands > 0, "Tap at least once");

/** The DJ's answer to a request (`played` once it has played). */
export const decideSchema = z
  .object({ status: z.enum(["accepted", "dismissed", "played"]), score: z.number().min(0).max(100).nullable().default(null), score_detail: z.record(z.string().max(40), z.unknown()).nullable().default(null) })
  .strict();

/** What the DJ's screen tells guests is playing (and which position reactions belong to). */
export const nowPlayingSchema = z
  .object({ now: z.object({ position: z.number().int().min(0).max(999), track: trackSnapshotSchema, show: z.boolean() }).nullable() })
  .strict();

export type NowPlaying = NonNullable<z.infer<typeof nowPlayingSchema>["now"]>;

/** What a guest's page shows. Never ids, client ids, other guests' names or the plan. */
export interface GuestView {
  kind: GuestKind;
  /** The gig's name, when the set belongs to one. */
  title: string | null;
  gig_date: string | null;
  /** The set is running (requests) — reactions and "now playing" make sense. */
  live: boolean;
  now: { name: string; artist: string; image: string | null } | null;
  /** Which track of the set is playing (its position) while live, also when the DJ hides its name: the page's tap totals are per track. */
  position: number | null;
  /** This guest's own requests, newest first. */
  mine: { id: string; name: string; artist: string; status: GuestRequest["status"]; created_at: string }[];
}

/** Columns read from `guest_requests` (never `client_id` or the guest fingerprint). */
export const REQUEST_COLUMNS = "id, kind, status, spotify_id, title, artist, track, guest_name, message, score, created_at, decided_at";

export function toGuestRequest(row: Record<string, unknown>): GuestRequest {
  const track = (row.track ?? {}) as Partial<GuestTrack>;
  return {
    id: String(row.id),
    kind: row.kind === "collab" ? "collab" : "request",
    status: (row.status as RequestStatus) ?? "pending",
    track: {
      spotify_id: String(row.spotify_id ?? track.spotify_id ?? ""),
      name: String(row.title ?? track.name ?? ""),
      artist: String(row.artist ?? track.artist ?? ""),
      album: track.album ?? "",
      image: guestMediaUrl(track.image),
      bpm: track.bpm ?? null,
      original_bpm: track.original_bpm ?? track.bpm ?? null,
      musical_key: track.musical_key ?? null,
      camelot_label: track.camelot_label ?? null,
      duration_ms: track.duration_ms ?? 0,
      preview_url: guestMediaUrl(track.preview_url),
    },
    guest_name: (row.guest_name as string | null) ?? null,
    message: (row.message as string | null) ?? null,
    created_at: String(row.created_at ?? ""),
    decided_at: (row.decided_at as string | null) ?? null,
    score: typeof row.score === "number" ? row.score : null,
  };
}
