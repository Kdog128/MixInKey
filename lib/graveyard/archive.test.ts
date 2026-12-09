import { describe, expect, it } from "vitest";
import { buildArchive, type GraveTrack } from "@/lib/graveyard/archive";
import { emptyGraveyard, readMarks } from "@/lib/graveyard/model";
import type { ReviewedSet } from "@/lib/review/patterns";
import type { SetLog } from "@/lib/review/log";

const track = (id: string): GraveTrack => ({ spotify_id: id, title: `Title ${id}`, artist: `Artist ${id}`, mix: null, artwork_url: null, bpm: 124, camelot: "8A", preview_url: null, duration_ms: 300_000 });
const snap = (id: string) => ({ spotify_id: id, name: `Title ${id}`, artist: `Artist ${id}`, image: null, bpm: 124, camelot_label: "8A", duration_ms: 300_000 });

function set(gig_id: string, name: string, startedAt: number, played: string[], skipped: string[], pool: string[]): ReviewedSet {
  const log = {
    plan: [],
    played: played.map((id) => ({ track: snap(id) })),
    started_at: startedAt,
    ended_at: startedAt + 3_600_000,
    skipped: skipped.map((id) => ({ track: snap(id), at: startedAt + 60_000, position: 1 })),
    swapped: [],
    requests: [],
    reactions: { fire: 0, ice: 0, hands: 0 },
  } as unknown as SetLog;
  return { gig_id, name, date: null, rating: null, log, pool: pool.map((id) => ({ spotify_id: id, title: `Title ${id}`, artist: `Artist ${id}` })), iced: [] };
}

const OCT = Date.parse("2026-10-31T22:00:00Z");
const NOV = Date.parse("2026-11-20T22:00:00Z");

describe("buildArchive", () => {
  const sets = [set("g1", "Halloween", OCT, ["a", "b"], ["s1", "x"], ["a", "b", "n1", "n2", "x"]), set("g2", "Terrace", NOV, ["c"], ["s1"], ["c", "n1"])];
  const pools = new Map([
    ["g1", ["a", "b", "n1", "n2", "x"].map(track)],
    ["g2", ["c", "n1"].map(track)],
  ]);

  it("lays every track in one plot (iced, then skipped, then never played), most repeated first", () => {
    const { graves } = buildArchive({ sets, pools, iced: [{ gig: "Halloween", at: "2026-10-30T10:00:00Z", track: track("x") }], lists: emptyGraveyard(), revived: new Map(), targets: [] });
    expect(graves.map((g) => [g.reason, g.track.spotify_id, g.count])).toEqual([
      ["iced", "x", 1],
      ["skipped", "s1", 2],
      ["never_played", "n1", 2],
      ["never_played", "n2", 1],
    ]);
    expect(graves[1].gigs).toEqual(["Terrace", "Halloween"]);
    expect(graves[2].gigs).toEqual(["Terrace", "Halloween"]);
  });

  it("leaves out tracks on either list; tracks back in an upcoming pool have risen (last in their plot)", () => {
    const lists = readMarks([
      { reaction: "always", spotify_id: "s1", title: "Title s1", artist: "Artist s1", created_at: "2026-12-01T00:00:00Z" },
      { reaction: "never", spotify_id: null, title: "Title n2", artist: "Artist n2", created_at: "2026-12-01T00:00:00Z" },
    ]);
    const { graves } = buildArchive({ sets, pools, iced: [], lists, revived: new Map([["n1", ["g3"]]]), targets: [] });
    expect(graves.map((g) => [g.reason, g.track.spotify_id, g.back_in])).toEqual([
      ["skipped", "x", []],
      ["never_played", "n1", ["g3"]],
    ]);
  });

  it("is empty with no sets and no ices", () => {
    expect(buildArchive({ sets: [], pools: new Map(), iced: [], lists: emptyGraveyard(), revived: new Map(), targets: [] }).graves).toEqual([]);
  });
});
