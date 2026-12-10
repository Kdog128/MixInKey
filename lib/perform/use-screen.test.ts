import { describe, expect, it } from "vitest";
import { holdWakeLock } from "@/lib/perform/use-screen";

/** A page whose visibility the test flips, and a wake lock whose requests it settles. */
function fakes() {
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const sentinels: Array<WakeLockSentinel & { released: boolean }> = [];
  const pending: Array<(granted: boolean) => void> = [];
  const wakeLock = {
    request: () =>
      new Promise<WakeLockSentinel>((resolve, reject) => {
        pending.push((granted) => {
          if (!granted) return reject(new DOMException("Refused", "NotAllowedError"));
          const sentinel = Object.assign(new EventTarget(), {
            type: "screen" as const,
            released: false,
            onrelease: null,
            release: async () => {
              if (sentinel.released) return;
              sentinel.released = true;
              sentinel.dispatchEvent(new Event("release"));
            },
          });
          sentinels.push(sentinel);
          resolve(sentinel);
        });
      }),
  };
  const show = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  const settle = async (granted = true) => {
    pending.shift()?.(granted);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { doc: doc as unknown as Document, wakeLock: wakeLock as unknown as WakeLock, sentinels, pending, show, settle };
}

describe("holdWakeLock", () => {
  it("takes the lock, and takes it again when the page is shown after the browser released it", async () => {
    const f = fakes();
    const held: boolean[] = [];
    const stop = holdWakeLock((h) => held.push(h), f.wakeLock, f.doc);
    await f.settle();
    expect(held).toEqual([true]);

    f.show("hidden");
    await f.sentinels[0].release();
    f.show("visible");
    await f.settle();
    expect(held).toEqual([true, false, true]);

    stop();
    expect(f.sentinels.map((s) => s.released)).toEqual([true, true]);
  });

  it("makes one request at a time, so a hide and show mid-request can't leave a lock behind", async () => {
    const f = fakes();
    const stop = holdWakeLock(() => {}, f.wakeLock, f.doc);
    f.show("hidden");
    f.show("visible");
    expect(f.pending).toHaveLength(1);

    await f.settle();
    expect(f.pending).toHaveLength(0);
    stop();
    expect(f.sentinels.map((s) => s.released)).toEqual([true]);
  });

  it("asks again once the request settles if the page was shown meanwhile and no lock came of it", async () => {
    const f = fakes();
    const held: boolean[] = [];
    holdWakeLock((h) => held.push(h), f.wakeLock, f.doc);
    f.show("hidden");
    f.show("visible");
    // The browser refuses the request made before the hide; the page is visible again, so it asks once more.
    await f.settle(false);
    expect(f.pending).toHaveLength(1);
    await f.settle();
    expect(held).toEqual([false, true]);
    expect(f.pending).toHaveLength(0);
  });

  it("releases a lock that arrives after it was stopped", async () => {
    const f = fakes();
    const held: boolean[] = [];
    const stop = holdWakeLock((h) => held.push(h), f.wakeLock, f.doc);
    stop();
    await f.settle();
    expect(f.sentinels[0].released).toBe(true);
    expect(held).toEqual([false]);
  });
});
