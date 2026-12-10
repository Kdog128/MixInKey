import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GraveyardLists, TrackMark } from "@/lib/graveyard/model";

vi.mock("@/components/ui/toast", () => ({ toast: vi.fn() }));

const mark = (list: "never" | "always", spotify_id: string): TrackMark => ({
  list,
  spotify_id,
  track_key: spotify_id,
  title: spotify_id,
  artist: "A",
  context: "pool",
  created_at: "2026-12-10T00:00:00Z",
  track: {},
});
const lists = (never: string[], always: string[] = []): GraveyardLists => ({ never: never.map((id) => mark("never", id)), always: always.map((id) => mark("always", id)) });
const track = (id: string) => ({ spotify_id: id, title: id, artist: "A" });

/** A fetch whose answers the test hands out one at a time. */
function controlledFetch() {
  const pending: { method: string; resolve: (body: GraveyardLists) => void }[] = [];
  const fetchMock = vi.fn((_input: string, init?: RequestInit) =>
    new Promise<Response>((resolve) => pending.push({ method: init?.method ?? "GET", resolve: (body) => resolve(Response.json(body)) }))
  );
  return { fetchMock, pending };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("graveyard client state", () => {
  it("a slow first load doesn't overwrite a mark saved while it was in flight", async () => {
    const { fetchMock, pending } = controlledFetch();
    vi.stubGlobal("fetch", fetchMock);
    const client = await import("@/lib/graveyard/client");
    const load = client.refreshGraveyard();
    const saved = client.setMark(track("x"), "never", "pool");
    await tick();
    pending[1].resolve(lists(["x"])); // the PUT answers first
    expect(await saved).toBe(true);
    pending[0].resolve(lists([])); // then the stale GET
    await load;
    expect(client.graveyardSnapshot().lists.never.map((m) => m.spotify_id)).toEqual(["x"]);
  });

  it("a track stays busy until its last queued change lands", async () => {
    const { fetchMock, pending } = controlledFetch();
    vi.stubGlobal("fetch", fetchMock);
    const client = await import("@/lib/graveyard/client");
    const busy = () => client.graveyardSnapshot().busy.has("x");
    const first = client.setMark(track("x"), "never", "pool");
    const second = client.setMark(track("x"), "always", "pool");
    expect(busy()).toBe(true);
    await tick();
    pending[0].resolve(lists(["x"]));
    await first;
    expect(busy()).toBe(true); // the second is still on the way
    await tick();
    pending[1].resolve(lists([], ["x"]));
    await second;
    expect(busy()).toBe(false);
  });

  it("changes run one at a time, in order, so an older answer can't replace a newer one", async () => {
    const { fetchMock, pending } = controlledFetch();
    vi.stubGlobal("fetch", fetchMock);
    const client = await import("@/lib/graveyard/client");
    const first = client.setMark(track("x"), "never", "pool");
    const second = client.setMark(track("x"), "always", "pool");
    await tick();
    expect(pending).toHaveLength(1); // the second waits for the first
    pending[0].resolve(lists(["x"]));
    await first;
    await tick();
    expect(pending).toHaveLength(2);
    pending[1].resolve(lists([], ["x"]));
    await second;
    expect(client.graveyardSnapshot().lists).toMatchObject({ never: [], always: [{ spotify_id: "x" }] });
    expect(client.graveyardSnapshot().busy.size).toBe(0);
  });
});
