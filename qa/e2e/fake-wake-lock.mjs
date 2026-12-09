/**
 * A fake Screen Wake Lock for Playwright: headless Chromium has the API but
 * refuses the lock, so Perform mode would always say "Screen may sleep".
 * `navigator.wakeLock.request("screen")` resolves to a sentinel the test can
 * release (as the browser does when the tab is hidden), and counts requests
 * in `window.__wakeLock.requests`. Used by the Perform mode e2e test and the
 * evidence captures.
 */

/** Call before the page loads. */
export async function installFakeWakeLock(context) {
  await context.addInitScript(() => {
    const state = { requests: 0, held: null };
    window.__wakeLock = state;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async (type) => {
          state.requests += 1;
          const sentinel = new EventTarget();
          Object.assign(sentinel, {
            type,
            released: false,
            release: async () => {
              if (sentinel.released) return;
              sentinel.released = true;
              sentinel.dispatchEvent(new Event("release"));
            },
          });
          state.held = sentinel;
          return sentinel;
        },
      },
    });
  });
}
