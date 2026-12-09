import { describe, expect, it } from "vitest";
import { OUTBOX_KEY, type Outbox } from "@/lib/perform/outbox";
import { localSetLog } from "@/lib/review/client";

const GIG = "6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c";
const track = (name: string) => ({ spotify_id: `id-${name}`, name, artist: "X", image: null, bpm: 124, camelot_label: "8A", duration_ms: 300_000 });
const started = (id: string, name: string, position: number, at: number) => ({ id, type: "track_started" as const, at, position, from_position: null, deck: null, source: "manual" as const, confidence: null, spotify_id: `id-${name}`, track: track(name), payload: {} });
const create = (id: string, started_at: string, gig_id: string | null = GIG, mode: "perform" | "chill" = "perform") => ({ id, gig_id, setlist_id: null, mode, plan: [track("A"), track("B")], settings: {}, started_at });
const storage = (outbox: Outbox) => ({ getItem: (key: string) => (key === OUTBOX_KEY ? JSON.stringify(outbox) : null) });

describe("localSetLog", () => {
  it("reads the gig's last ended Perform-mode set from the outbox", () => {
    const outbox: Outbox = {
      s1: { create: create("s1", "2026-12-05T22:00:00Z"), events: [started("e1", "A", 0, 1_000), started("e2", "B", 1, 301_000)], end: { ended_at: "2026-12-05T22:10:00Z" } },
      s2: { create: create("s2", "2026-12-06T22:00:00Z"), events: [started("e3", "A", 0, 2_000)], end: null },
      s3: { create: create("s3", "2026-12-07T22:00:00Z", GIG, "chill"), events: [], end: { ended_at: "2026-12-07T23:00:00Z" } },
      s4: { create: create("s4", "2026-12-08T22:00:00Z", null), events: [], end: { ended_at: "2026-12-08T23:00:00Z" } },
    };
    const log = localSetLog(GIG, storage(outbox));
    expect(log?.played.map((p) => p.track.name)).toEqual(["A", "B"]);
    expect(log?.plan).toHaveLength(2);
  });

  it("falls back to the latest open set, and is null without one", () => {
    expect(localSetLog(GIG, storage({ s2: { create: create("s2", "2026-12-06T22:00:00Z"), events: [started("e3", "A", 0, 2_000)], end: null } }))?.played).toHaveLength(1);
    expect(localSetLog(GIG, storage({}))).toBeNull();
    expect(localSetLog(GIG, { getItem: () => "not json" })).toBeNull();
  });
});
