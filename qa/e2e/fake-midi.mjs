/**
 * A fake Web MIDI device for Playwright: replaces `navigator.requestMIDIAccess`
 * with one input/output pair named `name`, and lets the test play raw MIDI
 * bytes into it. Used by the live-sync e2e test and the evidence captures.
 */

/** Call before the page loads. */
export async function installFakeMidi(context, { name = "DDJ-400" } = {}) {
  await context.addInitScript((portName) => {
    const listeners = new Set();
    const input = {
      id: "fake-input",
      name: portName,
      type: "input",
      state: "connected",
      addEventListener: (type, fn) => type === "midimessage" && listeners.add(fn),
      removeEventListener: (_type, fn) => listeners.delete(fn),
      close: async () => input,
    };
    const sent = [];
    const output = { id: "fake-output", name: portName, type: "output", send: (bytes) => sent.push([...bytes]) };
    const access = { inputs: new Map([[input.id, input]]), outputs: new Map([[output.id, output]]), onstatechange: null };
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async (options) => {
        window.__fakeMidi.requests.push(Boolean(options?.sysex));
        return access;
      },
    });
    window.__fakeMidi = {
      requests: [],
      sent,
      play: (frames) =>
        frames.forEach((bytes) => {
          const event = { data: new Uint8Array(bytes), timeStamp: performance.now() };
          listeners.forEach((fn) => fn(event));
        }),
    };
  }, name);
}

/** Plays raw MIDI frames (arrays of 3 bytes) into the fake input. */
export async function playMidi(page, frames) {
  await page.evaluate((f) => window.__fakeMidi.play(f), frames);
}
