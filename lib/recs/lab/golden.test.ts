import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatGoldenScore,
  GOLDEN_SEEDS,
  MOCK_GOLDEN_RATINGS,
  MOCK_GOLDEN_SEEDS,
  scoreGolden,
  type GoldenRating,
  type GoldenSeed,
} from "@/lib/recs/lab/golden";
import { scoreEngine } from "@/lib/recs/lab/run";
import { mockProviders } from "@/lib/recs/mock/providers";
import { trackKey } from "@/lib/recs/normalize";

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rating = (seed_id: string, name: string, artist: string, value: 1 | -1): GoldenRating => ({
  seed_id,
  pick_key: trackKey(name, artist),
  pick_spotify_id: null,
  pick_name: name,
  pick_artist: artist,
  rating: value,
});

describe("scoreGolden", () => {
  it("is liked minus disliked over the top 3, averaged over rated seeds", () => {
    const result = scoreGolden(
      [
        { seed_id: "a", picks: [{ name: "One", artist: "X" }, { name: "Two", artist: "X" }, { name: "Three", artist: "X" }] },
        { seed_id: "b", picks: [{ name: "Four", artist: "Y" }] },
        { seed_id: "unrated-seed", picks: [{ name: "Five", artist: "Z" }] },
      ],
      [rating("a", "One", "X", 1), rating("a", "Two", "X", 1), rating("a", "Three", "X", -1), rating("b", "Four", "Y", 1)]
    );
    expect(result.seeds).toBe(2);
    expect(result.perSeed[0].score).toBeCloseTo(1 / 3);
    expect(result.perSeed[1].score).toBeCloseTo(1 / 3);
    expect(result.score).toBe(0.33);
    expect(result.unrated).toBe(0);
  });

  it("matches ratings by song, not by a particular release's title", () => {
    const result = scoreGolden([{ seed_id: "a", picks: [{ name: "Static Bloom (Extended Mix)", artist: "Kilo Harbor" }] }], [
      rating("a", "Static Bloom", "Kilo Harbor", 1),
    ]);
    expect(result.perSeed[0].liked).toBe(1);
  });
});

describe("the engine on the fixture golden set", () => {
  it("never puts a 👎 pick in a top 3 or leaves a seed without a 👍 (unrated new picks are reported, not failed)", async () => {
    const { score, runs } = await scoreEngine(MOCK_GOLDEN_SEEDS, MOCK_GOLDEN_RATINGS, mockProviders);
    // Reported in every PR: `pnpm recs:score` prints it.
    console.info(formatGoldenScore(score));
    for (const s of score.perSeed) {
      console.info(`  ${s.seed_id}: ${s.picks.map((p) => `${p.name}${p.rating === 1 ? " 👍" : p.rating === -1 ? " 👎" : ""}`).join(" · ")}`);
    }
    expect(runs.every((r) => r.resolved)).toBe(true);
    expect(score.disliked).toBe(0);
    for (const s of score.perSeed) expect(s.liked, s.seed_id).toBeGreaterThan(0);
  });
});

describe("the recs_golden_seeds migration", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261210010000_recs_golden.sql"), "utf8");
  const q = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const row = (s: GoldenSeed, position: number) =>
    `(${[q(s.id), position, q(s.title), q(s.artist), q(s.genre), s.spotify_id ? q(s.spotify_id) : "null", s.paired_with ? `${q(JSON.stringify(s.paired_with))}::jsonb` : "null"].join(", ")})`;

  it("seeds exactly GOLDEN_SEEDS, in order", () => {
    GOLDEN_SEEDS.forEach((s, i) => expect(sql).toContain(row(s, i + 1)));
    expect(sql.match(/^ {2}\('[a-z0-9-]+', \d+, /gm)).toHaveLength(GOLDEN_SEEDS.length);
    expect(new Set(GOLDEN_SEEDS.map((s) => s.id)).size).toBe(GOLDEN_SEEDS.length);
  });

  it("is the test pair plus 20 house, UK garage and Afro house tracks", () => {
    expect(GOLDEN_SEEDS[0]).toMatchObject({ id: "dont-believe-it", spotify_id: "5TbTOkgK8UAjtjIuIVPAjE" });
    expect(GOLDEN_SEEDS).toHaveLength(21);
    for (const genre of ["uk garage", "afro house"] as const) expect(GOLDEN_SEEDS.some((s) => s.genre === genre)).toBe(true);
  });
});
