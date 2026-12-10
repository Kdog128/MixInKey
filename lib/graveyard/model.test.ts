import { describe, expect, it } from "vitest";
import { graveyardFingerprint, graveyardFragments, graveyardNote, graveyardIndex, markKey, markOf, readMarks } from "@/lib/graveyard/model";

const row = (reaction: string, title: string, artist: string, spotify_id: string | null, created_at: string, extra: Record<string, unknown> = {}) => ({
  reaction,
  title,
  artist,
  spotify_id,
  track_key: markKey({ title, artist }),
  context: "pool",
  created_at,
  track: { artwork_url: null },
  ...extra,
});

describe("never-play / always-play lists", () => {
  it("the latest mark per track wins; other reactions are ignored; newest first", () => {
    const lists = readMarks([
      row("never", "Gypsy Woman", "Crystal Waters", "sp1", "2026-12-01T00:00:00Z"),
      row("fire", "Finally", "Kings of Tomorrow", "sp2", "2026-12-02T00:00:00Z"),
      row("always", "Finally", "Kings of Tomorrow", "sp2", "2026-12-03T00:00:00Z"),
      row("always", "Gypsy Woman", "Crystal Waters", "sp1", "2026-12-04T00:00:00Z"),
      row("never", "Show Me Love", "Robin S", null, "2026-12-05T00:00:00Z"),
    ]);
    expect(lists.always.map((m) => m.title)).toEqual(["Gypsy Woman", "Finally"]);
    expect(lists.never.map((m) => m.title)).toEqual(["Show Me Love"]);
  });

  it("a newer mark without a Spotify id replaces an older one that had it (same track key)", () => {
    const lists = readMarks([
      row("never", "Gypsy Woman", "Crystal Waters", "sp1", "2026-12-01T00:00:00Z"),
      row("always", "Gypsy Woman", "Crystal Waters", null, "2026-12-04T00:00:00Z"),
    ]);
    expect(lists.never).toEqual([]);
    expect(lists.always.map((m) => m.title)).toEqual(["Gypsy Woman"]);
    expect(graveyardIndex(lists).listOf({ spotify_id: "sp1", title: "Gypsy Woman", artist: "Crystal Waters" })).toBe("always");
  });

  it("matches by Spotify id, else by artist | title | version", () => {
    const lists = readMarks([row("never", "Show Me Love", "Robin S", null, "2026-12-05T00:00:00Z"), row("always", "Finally", "Kings of Tomorrow", "sp2", "2026-12-03T00:00:00Z")]);
    expect(markOf({ spotify_id: "other", title: "Show Me Love", artist: "Robin S." }, lists)).toBe("never");
    expect(markOf({ spotify_id: "sp2", title: "Finally (Re-edit)", artist: "Someone" }, lists)).toBe("always");
    expect(markOf({ spotify_id: "sp3", title: "Show Me Love", artist: "Robin S", mix: "Stonebridge Remix" }, lists)).toBeNull();
    const index = graveyardIndex(lists);
    expect(index.alwaysArtist("Kings of Tomorrow, Julie McKnight")).toBe("Kings of Tomorrow");
    expect(index.alwaysArtist("Robin S")).toBeNull();
  });

  it("the research log's note names the lists", () => {
    expect(graveyardNote(readMarks([]))).toBeNull();
    const lists = readMarks([row("never", "Show Me Love", "Robin S", null, "2026-12-05T00:00:00Z"), row("always", "Finally", "Kings of Tomorrow", "sp2", "2026-12-03T00:00:00Z")]);
    expect(graveyardNote(lists)).toBe("Your lists: leaving out Robin S — Show Me Love; leaning toward Kings of Tomorrow — Finally.");
  });

  it("prompt lines and the cache fingerprint follow the lists", () => {
    const empty = readMarks([]);
    expect(graveyardFragments(empty)).toEqual([]);
    expect(graveyardFingerprint(empty)).toBe("");
    const lists = readMarks([row("never", "Show Me Love", "Robin S", null, "2026-12-05T00:00:00Z"), row("always", "Finally", "Kings of Tomorrow", "sp2", "2026-12-03T00:00:00Z")]);
    expect(graveyardFragments(lists)).toEqual([
      expect.stringMatching(/^Always-play staples .*: Kings of Tomorrow — Finally$/),
      expect.stringMatching(/^Never play again .*: Robin S — Show Me Love$/),
    ]);
    expect(graveyardFingerprint(lists)).not.toBe(graveyardFingerprint(readMarks([row("never", "Show Me Love", "Robin S", null, "2026-12-05T00:00:00Z")])));
  });
});
