/**
 * Browser Web MIDI access. Works in Chrome, Edge and Opera on desktop;
 * Firefox only with a site permission add-on; not in Safari.
 */

export function webMidiSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
}

export interface MidiPort {
  id: string;
  name: string;
}

export function listInputs(access: MIDIAccess): MidiPort[] {
  return [...access.inputs.values()].map((input) => ({ id: input.id, name: input.name ?? input.id }));
}

/** Epoch ms for a MIDI message, from its high-resolution timestamp when the browser gives one. */
export function messageTime(event: MIDIMessageEvent): number {
  return event.timeStamp > 0 ? Math.round(performance.timeOrigin + event.timeStamp) : Date.now();
}

/**
 * Sends SysEx to the output named like `inputName`. This needs a second,
 * stronger permission ("control and reprogram MIDI devices"), so it's asked
 * for only when the user requests it.
 */
export async function sendSysex(inputName: string, bytes: number[]): Promise<boolean> {
  const access = await navigator.requestMIDIAccess({ sysex: true });
  const output = [...access.outputs.values()].find((o) => o.name === inputName);
  if (!output) return false;
  output.send(bytes);
  return true;
}
