/**
 * Raw DDJ-400 MIDI bytes for tests and the Playwright simulation, matching
 * Pioneer's message list: buttons send note-on 127 on press and note-on 0 on
 * release; faders send a 14-bit MSB/LSB pair.
 */
import type { DeckId } from "@/lib/midi/mapping";

type Bytes = [number, number, number];

const press = (status: number, note: number): Bytes[] => [
  [status, note, 0x7f],
  [status, note, 0x00],
];

const fourteenBit = (status: number, msb: number, value: number): Bytes[] => [
  [status, msb, value],
  [status, msb + 0x20, 0],
];

export const ddj400 = {
  play: (deck: DeckId) => press(0x8f + deck, 0x0b),
  cueDown: (deck: DeckId): Bytes[] => [[0x8f + deck, 0x0c, 0x7f]],
  cueUp: (deck: DeckId): Bytes[] => [[0x8f + deck, 0x0c, 0x00]],
  shiftPlay: (deck: DeckId) => press(0x8f + deck, 0x47),
  load: (deck: DeckId) => press(0x96, 0x45 + deck),
  /** `value` 0–127. */
  fader: (deck: DeckId, value: number) => fourteenBit(0xaf + deck, 0x13, value),
  /** `value` 0–127, 0 is hard left (deck 1). */
  crossfader: (value: number) => fourteenBit(0xb6, 0x1f, value),
};
