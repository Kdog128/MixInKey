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

/** Listeners per input port, so a port is closed only once nothing listens to it. */
const listening = new WeakMap<object, number>();

/**
 * Listens to an input's messages until the returned stop. When the last
 * listener stops, the port is closed a tick later: `addEventListener` opened
 * it, and an open port keeps other apps (Rekordbox) off the controller on
 * systems that give one app at a time. The tick lets a remount (React Strict
 * Mode) or a quick re-select listen again first, so the port isn't closed
 * under a new listener.
 */
export function listenToInput(port: Pick<MIDIInput, "addEventListener" | "removeEventListener" | "close">, handle: (event: MIDIMessageEvent) => void): () => void {
  port.addEventListener("midimessage", handle);
  listening.set(port, (listening.get(port) ?? 0) + 1);
  return () => {
    port.removeEventListener("midimessage", handle);
    listening.set(port, Math.max(0, (listening.get(port) ?? 1) - 1));
    setTimeout(() => {
      // Never throw from a React cleanup: a port that can't close is left as it is.
      if (!listening.get(port)) void Promise.resolve().then(() => port.close()).catch(() => undefined);
    }, 0);
  };
}

/**
 * Calls `refresh` when devices come and go, until the returned stop detaches
 * it (unless something newer replaced it), so an unmounted panel's state
 * setters aren't called and its `MIDIAccess` can be released.
 */
export function watchPorts(access: Pick<MIDIAccess, "onstatechange">, refresh: () => void): () => void {
  access.onstatechange = refresh;
  return () => {
    if (access.onstatechange === refresh) access.onstatechange = null;
  };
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
