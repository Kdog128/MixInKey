/**
 * MIDI messages → controller controls.
 *
 * `parseMidi` turns raw bytes into a note or CC message, and `readControl`
 * looks it up in a `ControllerMapping`. That mapping is either the built-in
 * `DDJ_400`, taken from Pioneer's DDJ-400 MIDI message list, or one recorded
 * in learn mode (`bindingFromMessage`, saved through `saveLearnedMapping`).
 * Only the controls that show which deck is live are mapped.
 */

export type DeckId = 1 | 2;

export type ButtonControl = "play" | "cue" | "load";
export type FaderControl = "fader";
export type ControlName = ButtonControl | FaderControl | "crossfader";

export interface MidiMessage {
  kind: "note" | "cc";
  /** 0–15 (MIDI channel 1–16). */
  channel: number;
  number: number;
  /** 0–127; note-off is a note with value 0. */
  value: number;
}

export interface Binding {
  control: ControlName;
  deck: DeckId | null;
  kind: MidiMessage["kind"];
  channel: number;
  number: number;
}

export interface ControllerMapping {
  id: string;
  name: string;
  bindings: Binding[];
}

export type ControlEvent =
  | { control: ButtonControl; deck: DeckId; pressed: boolean }
  | { control: FaderControl; deck: DeckId; value: number }
  | { control: "crossfader"; value: number };

/** Every control the live-deck inference reads, in learn-mode order. */
export const LEARN_CONTROLS: Array<{ control: ControlName; deck: DeckId | null; label: string }> = [
  { control: "play", deck: 1, label: "Deck 1 Play" },
  { control: "cue", deck: 1, label: "Deck 1 Cue" },
  { control: "load", deck: 1, label: "Deck 1 Load" },
  { control: "fader", deck: 1, label: "Deck 1 channel fader" },
  { control: "play", deck: 2, label: "Deck 2 Play" },
  { control: "cue", deck: 2, label: "Deck 2 Cue" },
  { control: "load", deck: 2, label: "Deck 2 Load" },
  { control: "fader", deck: 2, label: "Deck 2 channel fader" },
  { control: "crossfader", deck: null, label: "Crossfader" },
];

const deckChannel = (deck: DeckId) => deck - 1;
const MIXER_CHANNEL = 6;

/**
 * Pioneer DDJ-400, from its MIDI message list: decks on channels 1–2, mixer
 * and browser on channel 7. Faders are 14-bit (MSB then LSB); only the MSB is
 * read, since 128 steps is plenty to tell which deck is audible.
 */
export const DDJ_400: ControllerMapping = {
  id: "ddj-400",
  name: "Pioneer DDJ-400",
  bindings: [
    ...([1, 2] as const).flatMap((deck): Binding[] => [
      { control: "play", deck, kind: "note", channel: deckChannel(deck), number: 0x0b },
      { control: "cue", deck, kind: "note", channel: deckChannel(deck), number: 0x0c },
      { control: "fader", deck, kind: "cc", channel: deckChannel(deck), number: 0x13 },
      { control: "load", deck, kind: "note", channel: MIXER_CHANNEL, number: 0x45 + deck },
    ]),
    { control: "crossfader", deck: null, kind: "cc", channel: MIXER_CHANNEL, number: 0x1f },
  ],
};

/** Asks a DDJ-400 to send every control's current position (needs SysEx access). */
export const DDJ_400_POSITION_QUERY = [
  0xf0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x02, 0x06, 0x00, 0x03, 0x01, 0xf7,
];

/** Built-in mapping for a MIDI port name, if there is one. */
export function builtInMapping(portName: string): ControllerMapping | null {
  return /DDJ-?400/i.test(portName) ? DDJ_400 : null;
}

export function parseMidi(data: ArrayLike<number>): MidiMessage | null {
  if (data.length < 3) return null;
  const type = data[0] & 0xf0;
  const channel = data[0] & 0x0f;
  if (type === 0x90 || type === 0x80) {
    return { kind: "note", channel, number: data[1], value: type === 0x80 ? 0 : data[2] };
  }
  if (type === 0xb0) return { kind: "cc", channel, number: data[1], value: data[2] };
  return null;
}

const matches = (b: Pick<Binding, "kind" | "channel" | "number">, m: MidiMessage) =>
  b.kind === m.kind && b.channel === m.channel && b.number === m.number;

/** The control a message moves under `mapping`, or null when it isn't mapped. */
export function readControl(mapping: ControllerMapping, message: MidiMessage): ControlEvent | null {
  const binding = mapping.bindings.find((b) => matches(b, message));
  if (!binding) return null;
  if (binding.control === "crossfader") return { control: "crossfader", value: message.value / 127 };
  const deck = binding.deck!;
  if (binding.control === "fader") return { control: "fader", deck, value: message.value / 127 };
  // A note is pressed at any velocity (soft pad hits included); a CC button above half travel.
  return { control: binding.control, deck, pressed: message.kind === "note" ? message.value > 0 : message.value > 63 };
}

/**
 * The binding learned from the first message after "Learn" is armed.
 * Buttons may arrive as notes or CCs; a button's release (value 0) is ignored
 * so the press is what gets recorded. A note release never starts a binding,
 * whatever the target: learn moves on as a button goes down, so the previous
 * button's release arrives while the next control (a fader) is armed.
 */
export function bindingFromMessage(
  control: ControlName,
  deck: DeckId | null,
  message: MidiMessage
): Binding | null {
  const isButton = control === "play" || control === "cue" || control === "load";
  if (message.value === 0 && (isButton || message.kind === "note")) return null;
  return { control, deck, kind: message.kind, channel: message.channel, number: message.number };
}

/**
 * One message in learn mode, with `LEARN_CONTROLS[index]` armed: the mapping
 * with that control bound and the next unbound control to arm (null when
 * done), or null when the message doesn't bind (a release).
 */
export function learnFrom(
  mapping: ControllerMapping,
  index: number,
  message: MidiMessage
): { mapping: ControllerMapping; next: number | null } | null {
  const target = LEARN_CONTROLS[index];
  const binding = bindingFromMessage(target.control, target.deck, message);
  if (!binding) return null;
  const learned = withBinding(mapping, binding);
  const next = LEARN_CONTROLS.findIndex(
    (c, i) => i > index && !learned.bindings.some((b) => b.control === c.control && b.deck === c.deck)
  );
  return { mapping: learned, next: next === -1 ? null : next };
}

/** `mapping` with `binding` replacing any earlier binding of the same control. */
export function withBinding(mapping: ControllerMapping, binding: Binding): ControllerMapping {
  return {
    ...mapping,
    bindings: [
      ...mapping.bindings.filter(
        (b) => !(b.control === binding.control && b.deck === binding.deck) && !matches(b, toMessage(binding))
      ),
      binding,
    ],
  };
}

const toMessage = (b: Binding): MidiMessage => ({ ...b, value: 0 });

/** "Note 11 · ch 1", "CC 19 · ch 2". */
export function describeBinding(binding: Pick<Binding, "kind" | "channel" | "number">): string {
  return `${binding.kind === "note" ? "Note" : "CC"} ${binding.number} · ch ${binding.channel + 1}`;
}

const STORAGE_KEY = "mixinkey-learned-midi-mapping";

export function emptyLearnedMapping(portName: string): ControllerMapping {
  return { id: "learned", name: portName ? `Learned: ${portName}` : "Learned mapping", bindings: [] };
}

export function loadLearnedMapping(): ControllerMapping | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return parsed && Array.isArray(parsed.bindings) ? (parsed as ControllerMapping) : null;
  } catch {
    return null;
  }
}

export function saveLearnedMapping(mapping: ControllerMapping): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(mapping));
}

/** True when the mapping binds every control the inference reads. */
export function isCompleteMapping(mapping: ControllerMapping): boolean {
  return LEARN_CONTROLS.every(({ control, deck }) =>
    mapping.bindings.some((b) => b.control === control && b.deck === deck)
  );
}
