/**
 * What the controller says about the two decks, and which one the room hears.
 *
 * `applyControl` folds controller events into `MixerState`, following
 * Rekordbox's transport rules (PLAY toggles, CUE during playback goes back and
 * pauses, holding CUE while paused previews, LOAD is refused on a playing
 * deck). `readLive` turns that state into a live deck, each deck's level and
 * a confidence score.
 *
 * The controller never reports what Rekordbox is actually playing, only what
 * was pressed and moved. Confidence goes down when fader positions are
 * unknown, when two decks are close in level, and when a deck has played
 * longer than its track lasts (so it probably ended on its own).
 */
import type { ControlEvent, DeckId } from "@/lib/midi/mapping";

export interface DeckState {
  playing: boolean;
  /** CUE held while paused: Rekordbox previews from the cue point until release. */
  cueHeld: boolean;
  /** PLAY pressed during a cue preview: playback continues after CUE is released. */
  playOnRelease: boolean;
  /** Channel fader 0–1, or null until it has been moved or read back. */
  fader: number | null;
  /** When the deck last started playing (epoch ms). */
  playingSince: number | null;
  /** Count of accepted LOAD presses, so a new track can be told from the old one. */
  loads: number;
}

export interface MixerState {
  decks: Record<DeckId, DeckState>;
  /** 0 is hard deck 1, 1 is hard deck 2; null until moved or read back. */
  crossfader: number | null;
}

export interface LiveReading {
  deck: DeckId | null;
  /** Rough loudness in the room, 0–1. */
  levels: Record<DeckId, number>;
  /** Both decks are audible: a blend is in progress. */
  mixing: boolean;
  /** 0–1. */
  confidence: number;
}

/** Level below which a deck counts as silent (fader under about 10%). */
export const SILENT_LEVEL = 0.1;

/** How much louder the other deck must get before the live deck switches. */
export const SWITCH_MARGIN = 0.15;

/** Grace after a track's length before assuming it stopped on its own. */
export const OVERRUN_MS = 20_000;

export const DECKS: DeckId[] = [1, 2];

export const otherDeck = (deck: DeckId): DeckId => (deck === 1 ? 2 : 1);

const idleDeck = (): DeckState => ({
  playing: false,
  cueHeld: false,
  playOnRelease: false,
  fader: null,
  playingSince: null,
  loads: 0,
});

export function initialMixer(): MixerState {
  return { decks: { 1: idleDeck(), 2: idleDeck() }, crossfader: null };
}

export function applyControl(state: MixerState, event: ControlEvent, at: number): MixerState {
  if (event.control === "crossfader") return { ...state, crossfader: event.value };
  const deck = state.decks[event.deck];
  const next = (patch: Partial<DeckState>): MixerState => ({
    ...state,
    decks: { ...state.decks, [event.deck]: { ...deck, ...patch } },
  });

  switch (event.control) {
    case "fader":
      return next({ fader: event.value });
    case "play":
      if (!event.pressed) return state;
      if (deck.cueHeld) return next({ playOnRelease: true });
      return next({ playing: !deck.playing, playingSince: deck.playing ? null : at });
    case "cue":
      if (event.pressed) {
        return deck.playing
          ? next({ playing: false, playingSince: null })
          : next({ cueHeld: true, playingSince: at });
      }
      if (!deck.cueHeld) return state;
      return deck.playOnRelease
        ? next({ cueHeld: false, playOnRelease: false, playing: true })
        : next({ cueHeld: false, playingSince: null });
    case "load":
      if (!event.pressed || deck.playing || deck.cueHeld) return state;
      return next({ loads: deck.loads + 1 });
  }
}

/** Crossfader gain for a deck: constant power, normalized so the center is full on both. */
function crossfaderGain(deck: DeckId, position: number): number {
  const angle = (position * Math.PI) / 2;
  return Math.min(1, Math.SQRT2 * (deck === 1 ? Math.cos(angle) : Math.sin(angle)));
}

export function deckLevel(state: MixerState, deck: DeckId): number {
  const d = state.decks[deck];
  if (!d.playing && !d.cueHeld) return 0;
  return (d.fader ?? 1) * crossfaderGain(deck, state.crossfader ?? 0.5);
}

/**
 * The deck the room hears. `previous` adds hysteresis so the live deck only
 * changes once the other one is clearly louder. `durations` are the loaded
 * tracks' lengths in ms, when known.
 */
export function readLive(
  state: MixerState,
  previous: DeckId | null,
  at: number,
  durations: Partial<Record<DeckId, number | null>> = {}
): LiveReading {
  const levels = { 1: deckLevel(state, 1), 2: deckLevel(state, 2) };
  const audible = DECKS.filter((d) => levels[d] >= SILENT_LEVEL);
  const mixing = audible.length === 2;

  let deck: DeckId | null = null;
  if (audible.length === 1) deck = audible[0];
  if (mixing) {
    const louder: DeckId = levels[1] >= levels[2] ? 1 : 2;
    const holds =
      previous != null && levels[otherDeck(previous)] < levels[previous] * (1 + SWITCH_MARGIN);
    deck = holds ? previous : louder;
  }

  const separation = mixing
    ? 0.5 + (0.5 * Math.abs(levels[1] - levels[2])) / Math.max(levels[1], levels[2])
    : 1;
  const known = [state.decks[1].fader, state.decks[2].fader, state.crossfader].filter(
    (v) => v != null
  ).length;
  const knowledge = 0.55 + (0.45 * known) / 3;
  const since = deck ? state.decks[deck].playingSince : null;
  const duration = deck ? durations[deck] : null;
  const overran = since != null && duration != null && at - since > duration + OVERRUN_MS;
  const confidence = separation * knowledge * (overran ? 0.35 : 1);

  return { deck, levels, mixing, confidence: Math.round(confidence * 100) / 100 };
}

export type ConfidenceLabel = "High" | "Medium" | "Low";

export function confidenceLabel(confidence: number): ConfidenceLabel {
  if (confidence >= 0.75) return "High";
  if (confidence >= 0.45) return "Medium";
  return "Low";
}
