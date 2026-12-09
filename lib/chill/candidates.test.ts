import { describe, expect, it, vi } from "vitest";
import { chillSeeds, loadChillCandidates, type CandidateSources } from "@/lib/chill/candidates";
import type { BenchTrack, PoolTrack } from "@/lib/dig/model";
import type { Recommendation } from "@/lib/recs-client";
import { initialPerformState, perform } from "@/lib/perform/state";
import type { SetlistTrack } from "@/lib/setlist";

const row = (name: string): SetlistTrack => ({ spotify_id: `id-${name}`, position: 0, name, artist: "x", album: "", image: null, bpm: 124, original_bpm: 124, musical_key: null, camelot_label: "8A", duration_ms: 0 });
const dig = (title: string) => ({ spotify_id: `id-${title}`, title, artist: "y", artwork_url: null, bpm: 124, camelot: "8A", popularity: 40, duration_ms: 1, reason: "dig" }) as unknown as PoolTrack & BenchTrack;
const rec = (title: string) => ({ spotify_id: `id-${title}`, title, artist: "z", artwork_url: null, bpm: 124, camelot: "9A", reason: "engine" }) as unknown as Recommendation;

const ctx = { at: 1, newId: () => crypto.randomUUID() };

describe("chill candidates", () => {
  it("seeds the engine with now playing and the queue's last track", () => {
    const state = perform(initialPerformState([row("a"), row("b"), row("c")]), { type: "next" }, ctx).state;
    expect(chillSeeds(state).map((s) => s.spotify_id)).toEqual(["id-a", "id-c"]);
    const last = perform(perform(perform(initialPerformState([row("a"), row("b")]), { type: "next" }, ctx).state, { type: "next" }, ctx).state, { type: "next" }, ctx).state;
    expect(chillSeeds(last).map((s) => s.spotify_id)).toEqual(["id-b"]);
    expect(chillSeeds(initialPerformState([row("a")]))).toEqual([]);
  });

  it("puts the bench first, then the pool, then the engine's picks", async () => {
    const sources: CandidateSources = {
      dig: vi.fn(async () => ({ dig: { pool: [dig("pool")], bench: [dig("bench")] } })),
      recs: vi.fn(async () => [rec("recs")]),
    };
    const out = await loadChillCandidates({ gigId: "g", seeds: [{ spotify_id: "id-a", title: "a", artist: "x", album: "", bpm: 124, camelot: "8A" }], exclude: ["id-a"] }, sources);
    expect(out.tracks.map((t) => [t.title, t.source])).toEqual([
      ["bench", "bench"],
      ["pool", "pool"],
      ["recs", "recs"],
    ]);
    expect(out.note).toBeNull();
    expect(sources.recs).toHaveBeenCalledWith(expect.any(Array), ["id-a"], 8);
  });

  it("works without a gig, and says so when the gig's pool fails", async () => {
    const sources: CandidateSources = { dig: vi.fn(async () => Promise.reject(new Error("down"))), recs: vi.fn(async () => [rec("recs")]) };
    const seeds = [{ spotify_id: "id-a", title: "a", artist: "x", album: "", bpm: 124, camelot: "8A" }];
    expect(await loadChillCandidates({ gigId: null, seeds, exclude: [] }, sources)).toMatchObject({ tracks: [{ title: "recs" }], note: null });
    expect(sources.dig).not.toHaveBeenCalled();
    const failed = await loadChillCandidates({ gigId: "g", seeds, exclude: [] }, sources);
    expect(failed.note).toMatch(/pool didn’t load/);
  });

  it("doesn't ask the engine without seeds, and survives it failing", async () => {
    const sources: CandidateSources = { dig: vi.fn(async () => null), recs: vi.fn(async () => Promise.reject(new Error("x"))) };
    expect((await loadChillCandidates({ gigId: null, seeds: [], exclude: [] }, sources)).tracks).toEqual([]);
    expect(sources.recs).not.toHaveBeenCalled();
    const seeds = [{ spotify_id: "id-a", title: "a", artist: "x", album: "", bpm: 124, camelot: "8A" }];
    expect((await loadChillCandidates({ gigId: null, seeds, exclude: [] }, sources)).tracks).toEqual([]);
  });
});
