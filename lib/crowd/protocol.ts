/**
 * The crowd screen's sync protocol, pure: what Perform mode (the DJ screen)
 * sends a crowd screen, the messages both sides exchange, and the reducers
 * that turn messages and the passing of time into a "connected" status on
 * each side.
 *
 * Transports (both carry the same `CrowdMessage`s):
 * - Same device: a `BroadcastChannel` named `crowdChannelName(link)`, the
 *   link being the set's pick key, so the pairing survives a reload or
 *   "Perform it again" on either side.
 * - Another device: a read-only share token (`share_tokens`, scope `crowd`).
 *   The DJ screen stores the latest `CrowdState` on the server; the crowd
 *   screen polls `GET /api/perform/crowd/<token>` (backing off on errors,
 *   `pollDelay`) and, when Supabase is configured, also listens on a Realtime
 *   broadcast channel scoped by the token for an immediate "changed" nudge.
 *
 * Messages: `hello` (a screen opened or reconnects — the DJ answers with its
 * state), `state` (the full `CrowdState`, on every change and to every
 * hello), `heartbeat` (every `HEARTBEAT_MS` from both sides) and `bye` (the
 * window is closing). A side is connected while it heard the other within
 * `LOST_MS`. When the DJ screen closes, crowd screens show "closed", keep the
 * visuals running on the last state and the BPM clock, and pair again as
 * soon as Perform mode is back (its hello).
 *
 * 5c adds the request QR (`CrowdState.requestUrl`) and crowd reactions; they
 * travel through the server, not these messages.
 *
 * Key exports: `CrowdState`, `CrowdTrack`, `CrowdMessage`, `crowdState`,
 * `crowdChannelName`, `parseCrowdMessage`, `CrowdLink`, `crowdLink`,
 * `INITIAL_CROWD_LINK`, `SERVER_DJ`, `DjLink`, `djLink`, `connectedScreens`,
 * `pollDelay`, `HEARTBEAT_MS`, `LOST_MS`, `REMOTE_HEARTBEAT_MS`,
 * `REMOTE_LOST_MS`.
 */
import type { ArcPhase } from "@/lib/arc-colors";
import { setTimeline } from "@/lib/perform/intel";
import { playingIndex, type PerformState } from "@/lib/perform/state";
import type { BeatClock } from "@/lib/visualizer/clock";
import { setEnergy } from "@/lib/visualizer/palette";
import { parseVisualizerSettings, type VisualizerSettings } from "@/lib/visualizer/settings";

export const HEARTBEAT_MS = 2000;
/** No word from the other side for this long: not connected. */
export const LOST_MS = 6500;
/** Through the server the DJ screen's heartbeat is a write, so it beats slower and is missed later. */
export const REMOTE_HEARTBEAT_MS = 10_000;
export const REMOTE_LOST_MS = 25_000;

export interface CrowdTrack {
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot: string | null;
}

/** Everything a crowd screen shows; no ids, notes or plan beyond the colours. */
export interface CrowdState {
  /** Bumped on every change. */
  rev: number;
  /** Now playing, only when the DJ shows it. */
  track: CrowdTrack | null;
  /** The playing key (the Camelot ring glows on it even when the track is hidden). */
  camelot: string | null;
  /** The beat: the playing track's BPM from its start, or the DJ's tap. */
  clock: BeatClock | null;
  energy: number;
  phase: ArcPhase;
  /** The colour-language arc: each track's share of the set and colour; `here` is now (0–1). */
  arc: { color: string; from: number; to: number }[];
  here: number;
  visuals: Omit<VisualizerSettings, "deviceId">;
  /**
   * The playing track's preview, only while the source is preview playback
   * (the preview is audible then, so it hides nothing): the crowd screen
   * plays it itself.
   */
  preview: { id: string; title: string; artist: string; duration_ms: number | null } | null;
  /** The guest request page (5c), shown as a QR code. */
  requestUrl: string | null;
  /** The set has started and not ended. */
  live: boolean;
}

export type CrowdRole = "dj" | "crowd";

export type CrowdMessage =
  | { type: "hello" | "heartbeat" | "bye"; from: CrowdRole; id: string; at: number }
  | { type: "state"; from: "dj"; id: string; at: number; state: CrowdState };

export const crowdChannelName = (link: string) => `mixinkey-crowd:${link}`;

/** The crowd's view of the set at `at`. */
export function crowdState(
  state: PerformState,
  at: number,
  options: { rev: number; showTrack: boolean; clock: BeatClock | null; visuals: VisualizerSettings; requestUrl?: string | null }
): CrowdState {
  const playing = playingIndex(state);
  const track = playing != null ? state.order[playing] : null;
  const timeline = setTimeline(state, at);
  const total = timeline.totalMs || 1;
  const { energy, phase } = setEnergy(
    state.order.map((t) => t.bpm),
    playing
  );
  const { deviceId: _device, ...visuals } = options.visuals;
  return {
    rev: options.rev,
    track: track && options.showTrack ? { name: track.name, artist: track.artist, image: track.image, bpm: track.bpm, camelot: track.camelot_label } : null,
    camelot: track?.camelot_label ?? null,
    clock: playing != null ? options.clock : null,
    energy,
    phase,
    arc: timeline.tracks.map((t) => ({ color: t.color, from: t.startMs / total, to: t.endMs / total })),
    here: timeline.here,
    visuals,
    preview:
      track && visuals.source === "preview"
        ? { id: track.spotify_id || track.key, title: track.name, artist: track.artist, duration_ms: track.duration_ms || null }
        : null,
    requestUrl: options.requestUrl ?? null,
    live: playing != null && state.endedAt == null,
  };
}

const ROLES = new Set(["dj", "crowd"]);
const TYPES = new Set(["hello", "heartbeat", "bye", "state"]);

/** A message from the channel or the network, or null when it isn't one (another app, an old version). */
export function parseCrowdMessage(value: unknown): CrowdMessage | null {
  if (!value || typeof value !== "object") return null;
  const m = value as Record<string, unknown>;
  if (!TYPES.has(m.type as string) || !ROLES.has(m.from as string) || typeof m.id !== "string" || typeof m.at !== "number") return null;
  if (m.type !== "state") return { type: m.type as "hello", from: m.from as CrowdRole, id: m.id, at: m.at };
  const state = parseCrowdState(m.state);
  return m.from === "dj" && state ? { type: "state", from: "dj", id: m.id, at: m.at, state } : null;
}

/** A `CrowdState` from untrusted JSON (a message, the server), or null. */
export function parseCrowdState(value: unknown): CrowdState | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  if (typeof s.rev !== "number" || !Array.isArray(s.arc) || typeof s.energy !== "number") return null;
  const clock = s.clock as BeatClock | null;
  return {
    rev: s.rev,
    track: s.track && typeof s.track === "object" && typeof (s.track as CrowdTrack).name === "string" ? (s.track as CrowdTrack) : null,
    camelot: typeof s.camelot === "string" ? s.camelot : null,
    clock: clock && typeof clock.bpm === "number" && typeof clock.origin === "number" ? { bpm: clock.bpm, origin: clock.origin } : null,
    energy: s.energy,
    phase: s.phase === "peak" || s.phase === "comedown" ? s.phase : "building",
    arc: (s.arc as CrowdState["arc"]).filter((a) => a && typeof a.color === "string" && typeof a.from === "number" && typeof a.to === "number"),
    here: typeof s.here === "number" ? s.here : 0,
    visuals: (({ deviceId: _d, ...rest }) => rest)(parseVisualizerSettings(s.visuals)),
    preview: parsePreview(s.preview),
    requestUrl: typeof s.requestUrl === "string" ? s.requestUrl : null,
    live: s.live === true,
  };
}

function parsePreview(value: unknown): CrowdState["preview"] {
  if (!value || typeof value !== "object") return null;
  const p = value as Record<string, unknown>;
  if (typeof p.id !== "string" || typeof p.title !== "string" || typeof p.artist !== "string") return null;
  return { id: p.id, title: p.title, artist: p.artist, duration_ms: typeof p.duration_ms === "number" ? p.duration_ms : null };
}

// ─── The crowd screen's side ─────────────────────────────────────────────────

export type CrowdLinkStatus = "waiting" | "connected" | "lost" | "closed";

export interface CrowdLink {
  status: CrowdLinkStatus;
  /** The DJ screen heard last. */
  dj: string | null;
  seenAt: number | null;
  state: CrowdState | null;
}

export const INITIAL_CROWD_LINK: CrowdLink = { status: "waiting", dj: null, seenAt: null, state: null };

/**
 * The DJ id a crowd screen on another device gives the state it fetches
 * through the server. The server keeps only the DJ screen's latest snapshot,
 * stamped with when it was published, so those states are ordered by that
 * time (the event's `at`), not by `rev`: a reloaded Perform mode starts `rev`
 * again at 0, and a slow poll that lands after a newer one is older.
 */
export const SERVER_DJ = "server";

export type LinkEvent = { type: "message"; message: CrowdMessage; at: number } | { type: "tick"; at: number; lostMs?: number };

export function crowdLink(link: CrowdLink, event: LinkEvent): CrowdLink {
  if (event.type === "tick") {
    const lost = event.lostMs ?? LOST_MS;
    return link.status === "connected" && link.seenAt != null && event.at - link.seenAt > lost ? { ...link, status: "lost" } : link;
  }
  const { message, at } = event;
  if (message.from !== "dj") return link;
  if (message.type === "bye") return message.id === link.dj ? { ...link, status: "closed" } : link;
  const fresh =
    message.type === "state" &&
    (message.id === SERVER_DJ
      ? !link.state || link.seenAt == null || at >= link.seenAt
      : message.id !== link.dj || !link.state || message.state.rev >= link.state.rev);
  return {
    status: "connected",
    dj: message.id,
    // A late answer about an older moment mustn't make the link look older either.
    seenAt: message.id === SERVER_DJ && link.seenAt != null ? Math.max(link.seenAt, at) : at,
    state: fresh ? message.state : link.state,
  };
}

// ─── The DJ screen's side ────────────────────────────────────────────────────

/** Crowd screens heard from, by id, with when. */
export type DjLink = Readonly<Record<string, number>>;

export function djLink(link: DjLink, event: LinkEvent): DjLink {
  if (event.type === "tick") {
    const kept = Object.entries(link).filter(([, seen]) => event.at - seen <= LOST_MS);
    return kept.length === Object.keys(link).length ? link : Object.fromEntries(kept);
  }
  const { message, at } = event;
  if (message.from !== "crowd") return link;
  if (message.type === "bye") {
    if (!(message.id in link)) return link;
    const { [message.id]: _gone, ...rest } = link;
    return rest;
  }
  return { ...link, [message.id]: at };
}

export function connectedScreens(link: DjLink, at: number): number {
  return Object.values(link).filter((seen) => at - seen <= LOST_MS).length;
}

/** The next poll of the server after `failures` failures in a row: every 3 s (20 s while Realtime nudges), doubling to 30 s on errors, ±10% jitter. */
export function pollDelay(failures: number, { realtime = false, random = Math.random } = {}): number {
  const base = failures > 0 ? Math.min(30_000, 3000 * 2 ** failures) : realtime ? 20_000 : 3000;
  return Math.round(base * (0.9 + 0.2 * random()));
}
