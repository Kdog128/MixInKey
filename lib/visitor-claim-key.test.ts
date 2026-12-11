import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ID = "11111111-1111-4111-8111-111111111111";

/** A browser: localStorage, crypto and fetch, with the visitor id already made. */
function browser(fetchImpl: (url: string, init: RequestInit) => Promise<Response>) {
  const store = new Map<string, string>([["dj-companion-client-id", ID]]);
  vi.stubGlobal("window", {});
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  const fetch = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetch);
  return { store, fetch };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("registerClaimKey", () => {
  it("sends one random key per visitor id, once, and keeps it next to the id", async () => {
    const { store, fetch } = browser(async () => new Response(JSON.stringify({ registered: true })));
    const { registerClaimKey, claimKeyHeaders } = await import("@/lib/visitor-claim-key");
    await Promise.all([registerClaimKey(), registerClaimKey()]);
    await registerClaimKey();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/account/key");
    const headers = new Headers(init.headers);
    expect(headers.get("x-client-id")).toBe(ID);
    const key = headers.get("x-claim-key")!;
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.get(`mixinkey:claim-key:${ID}`)).toBe(key);
    expect(claimKeyHeaders().get("x-claim-key")).toBe(key);
  });

  it("tries again on the next page after a failure, but not after another browser's key won (409)", async () => {
    let status = 503;
    const { fetch } = browser(async () => new Response("{}", { status }));
    const { registerClaimKey } = await import("@/lib/visitor-claim-key");
    await registerClaimKey();
    await registerClaimKey();
    expect(fetch).toHaveBeenCalledTimes(2);
    status = 409;
    await registerClaimKey();
    await registerClaimKey();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe("two tabs opening the same visitor id at once", () => {
  /**
   * Two tabs of one browser: shared localStorage whose writes land a moment later (each tab can read the id
   * as having no key, as real tabs can), Web Locks or none, and a server that keeps the first key it's sent.
   * Answers each tab's module, and a third tab opened afterwards.
   */
  async function twoTabs({ locks }: { locks: boolean }) {
    const store = new Map<string, string>([["dj-companion-client-id", ID]]);
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void setTimeout(() => store.set(k, v), 0),
      removeItem: (k: string) => void store.delete(k),
    });
    const chains = new Map<string, Promise<unknown>>();
    const request = (name: string, work: () => Promise<unknown>) => {
      const run = (chains.get(name) ?? Promise.resolve()).then(work);
      chains.set(name, run.catch(() => {}));
      return run;
    };
    vi.stubGlobal("navigator", locks ? { locks: { request } } : {});
    let accepted: string | null = null;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const key = new Headers(init.headers).get("x-claim-key");
      await new Promise((resolve) => setTimeout(resolve, 5));
      accepted ??= key;
      return new Response("{}", { status: key === accepted ? 200 : 409 });
    });
    const tab = async () => {
      vi.resetModules();
      return import("@/lib/visitor-claim-key");
    };
    const [a, b] = [await tab(), await tab()];
    await Promise.all([a.registerClaimKey(), b.registerClaimKey()]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { a, b, c: await tab(), accepted: () => accepted };
  }

  for (const locks of [true, false]) {
    it(`every tab sends the key the server accepted (${locks ? "with" : "without"} Web Locks)`, async () => {
      const { a, b, c, accepted } = await twoTabs({ locks });
      expect(accepted()).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(c.claimKeyHeaders().get("x-claim-key")).toBe(accepted());
      expect(a.claimKeyHeaders().get("x-claim-key")).toBe(accepted());
      expect(b.claimKeyHeaders().get("x-claim-key")).toBe(accepted());
    });
  }
});
