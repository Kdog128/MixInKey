/**
 * Follows a planned set from controller activity.
 *
 * Each LOAD puts the next unplayed set position on that deck. When a deck's
 * track first becomes audible it has started. When the other deck takes over
 * as live (`readLive`), now-playing advances to its track. Every step emits
 * `PerformEvent`s with exact timestamps, shaped for the `perform_events` log.
 * `setNowPlaying` is the manual override; the controller carries on from
 * wherever it puts the set.
 */
import type { ControlEvent, DeckId } from "@/lib/midi/mapping";
import {
  DECKS,
  SILENT_LEVEL,
  applyControl,
  initialMixer,
  otherDeck,
  readLive,
  type LiveReading,
  type MixerState,
} from "@/lib/midi/mixer";

export type PerformEventType =
  | "track_loaded"
  | "track_started"
  | "transition_started"
  | "now_playing_changed"
  | "transition_ended"
  | "track_stopped";

export interface PerformEvent {
  type: PerformEventType;
  /** Epoch ms. */
  at: number;
  deck: DeckId | null;
  /** Set position (0-based) the event is about. */
  position: number | null;
  /** The position it replaced, for transitions and now-playing changes. */
  from: number | null;
  source: "controller" | "manual";
  confidence: number;
}

export interface SyncState {
  mixer: MixerState;
  /** Set position playing in the room, or null before the set starts. */
  now: number | null;
  /** Set position loaded on each deck. */
  deckTrack: Record<DeckId, number | null>;
  /** Whether each deck's loaded track has been heard yet. */
  started: Record<DeckId, boolean>;
  audible: Record<DeckId, boolean>;
  reading: LiveReading;
}

export interface SetInfo {
  /** Tracks in the set. */
  length: number;
  /** Track length in ms for a set position, when known. */
  durationAt?: (position: number) => number | null;
}

export function initialSync(): SyncState {
  const mixer = initialMixer();
  return {
    mixer,
    now: null,
    deckTrack: { 1: null, 2: null },
    started: { 1: false, 2: false },
    audible: { 1: false, 2: false },
    reading: readLive(mixer, null, 0),
  };
}

/** The set starting again: no deck holds a set position and nothing is playing. The mixer keeps its faders, since the hardware hasn't moved. */
export function restartSync(sync: SyncState): SyncState {
  return { ...sync, now: null, deckTrack: { 1: null, 2: null }, started: { 1: false, 2: false } };
}

/** The running order changed (Play next, Swap, Skip, an off-plan pick): `at` gives each old set position's new one, or null once its track left the set. */
export function remapSync(sync: SyncState, at: (position: number) => number | null): SyncState {
  const move = (position: number | null) => (position == null ? null : at(position));
  return { ...sync, now: move(sync.now), deckTrack: { 1: move(sync.deckTrack[1]), 2: move(sync.deckTrack[2]) } };
}

/** The set position after everything already playing or loaded, or null past the end. */
function nextPosition(sync: SyncState, deck: DeckId, set: SetInfo): number | null {
  const base = Math.max(sync.now ?? -1, sync.deckTrack[otherDeck(deck)] ?? -1);
  return base + 1 < set.length ? base + 1 : null;
}

/** Up next: the track cued on the other deck if it's ahead of now-playing, else the next in the set. */
export function upNext(sync: SyncState, set: SetInfo): number | null {
  const cued = sync.reading.deck ? sync.deckTrack[otherDeck(sync.reading.deck)] : null;
  if (cued != null && cued > (sync.now ?? -1)) return cued;
  const next = (sync.now ?? -1) + 1;
  return next < set.length ? next : null;
}

function durations(sync: SyncState, set: SetInfo): Partial<Record<DeckId, number | null>> {
  const of = (d: DeckId) => {
    const position = sync.deckTrack[d];
    return position != null ? (set.durationAt?.(position) ?? null) : null;
  };
  return { 1: of(1), 2: of(2) };
}

/** Re-reads the live deck without a controller event (e.g. once a second, so overruns show). */
export function refresh(sync: SyncState, at: number, set: SetInfo): SyncState {
  return { ...sync, reading: readLive(sync.mixer, sync.reading.deck, at, durations(sync, set)) };
}

export function applyEvent(
  sync: SyncState,
  control: ControlEvent,
  at: number,
  set: SetInfo
): { sync: SyncState; events: PerformEvent[] } {
  const mixer = applyControl(sync.mixer, control, at);
  const next: SyncState = {
    ...sync,
    mixer,
    deckTrack: { ...sync.deckTrack },
    started: { ...sync.started },
  };
  const loaded = DECKS.filter((d) => mixer.decks[d].loads !== sync.mixer.decks[d].loads);
  for (const deck of loaded) {
    next.deckTrack[deck] = nextPosition(next, deck, set);
    next.started[deck] = false;
  }
  next.reading = readLive(mixer, sync.reading.deck, at, durations(next, set));
  next.audible = {
    1: next.reading.levels[1] >= SILENT_LEVEL,
    2: next.reading.levels[2] >= SILENT_LEVEL,
  };

  const events: PerformEvent[] = [];
  const emit = (type: PerformEventType, deck: DeckId, from: number | null = null) =>
    events.push({
      type,
      at,
      deck,
      position: next.deckTrack[deck],
      from,
      source: "controller",
      confidence: next.reading.confidence,
    });
  // A deck heard before any LOAD was seen (loaded before connecting) follows the plan.
  // After "Start set" (now-playing picked, no deck holding it yet) the first deck to come up plays that track.
  const assume = (deck: DeckId) => {
    if (next.deckTrack[deck] != null) return;
    const picked = next.now != null && next.deckTrack[otherDeck(deck)] == null ? next.now : null;
    next.deckTrack[deck] = picked ?? nextPosition(next, deck, set);
  };

  for (const deck of loaded) emit("track_loaded", deck);

  for (const deck of DECKS) {
    if (!next.audible[deck] || sync.audible[deck]) continue;
    assume(deck);
    if (!next.started[deck]) {
      next.started[deck] = true;
      emit("track_started", deck);
    }
    if (next.audible[otherDeck(deck)]) {
      emit("transition_started", deck, next.deckTrack[otherDeck(deck)]);
    }
  }

  const live = next.reading.deck;
  if (live && live !== sync.reading.deck) {
    assume(live);
    const position = next.deckTrack[live];
    if (position != null && position !== next.now) {
      emit("now_playing_changed", live, next.now);
      next.now = position;
    }
  }

  for (const deck of DECKS) {
    if (next.audible[deck] || !sync.audible[deck]) continue;
    emit("track_stopped", deck);
    const other = otherDeck(deck);
    if (sync.audible[other] && next.audible[other]) emit("transition_ended", other, next.deckTrack[deck]);
  }

  return { sync: next, events };
}

/** Manual override: puts `position` on the live deck (or just marks it playing) and logs it. */
export function setNowPlaying(
  sync: SyncState,
  position: number,
  at: number
): { sync: SyncState; events: PerformEvent[] } {
  const deck = sync.reading.deck;
  const deckTrack = deck ? { ...sync.deckTrack, [deck]: position } : sync.deckTrack;
  const event: PerformEvent = {
    type: "now_playing_changed",
    at,
    deck,
    position,
    from: sync.now,
    source: "manual",
    confidence: 1,
  };
  return { sync: { ...sync, now: position, deckTrack }, events: [event] };
}

/** One log line: "#4 Bongo Fever started on Deck 2". */
export function describePerformEvent(event: PerformEvent, title: (position: number) => string): string {
  const track = event.position != null ? title(event.position) : "An unplanned track";
  const deck = event.deck ? ` on Deck ${event.deck}` : "";
  const from = event.from != null ? title(event.from) : null;
  switch (event.type) {
    case "track_loaded":
      return `${track} loaded${deck}`;
    case "track_started":
      return `${track} started${deck}`;
    case "transition_started":
      return from ? `Blend from ${from} into ${track}` : `Blend into ${track}`;
    case "now_playing_changed":
      return `Now playing ${track}${event.source === "manual" ? " (set by hand)" : ""}`;
    case "transition_ended":
      return `Blend into ${track} done`;
    case "track_stopped":
      return `${track} out${deck}`;
  }
}
