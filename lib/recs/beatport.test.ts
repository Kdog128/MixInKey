import { describe, expect, it } from "vitest";
import {
  beatportKey,
  chartLabel,
  chartReason,
  rankChartNeighbours,
  releaseFor,
  releaseTitle,
} from "@/lib/recs/beatport";
import { BEATPORT_CHARTS, BEATPORT_RELEASES } from "@/lib/recs/mock/fixtures";

const SEED = { title: "DON’T BELIEVE IT", artist: "John Summit, Absolutely" };

describe("chartLabel", () => {
  it("names DJ charts by curator and month, genre charts by name", () => {
    expect(chartLabel({ name: "April Picks", curator: "Hot Since 82", date: "2026-04-28" })).toBe("Hot Since 82's April chart");
    expect(chartLabel({ name: "Ibiza Tools", curator: "Mara Vey", date: null })).toBe("Mara Vey's chart “Ibiza Tools”");
    expect(chartLabel({ name: "Tech House Top 100", curator: null, date: "2026-12-01" })).toBe("the Tech House Top 100 chart");
    expect(chartLabel({ name: "Hype Chart", curator: null, date: null })).toBe("the Hype Chart");
  });
});

describe("rankChartNeighbours", () => {
  it("scores tracks sharing a chart with the seed, DJ charts above genre charts", () => {
    const ranked = rankChartNeighbours(BEATPORT_CHARTS, [SEED]);
    expect(ranked.map((n) => n.title)).toEqual(["Late Checkout", "Second Wind", "Night Bus Theory", "Concrete Bloom", "Pressure Point"]);
    expect(chartReason(ranked[0])).toBe("On Mara Vey's April chart with it");
  });

  it("counts an original and its remix on one chart as one appearance", () => {
    const chart = {
      url: "c",
      name: "April Picks",
      curator: "Mara Vey",
      genre: null,
      date: "2026-04-28",
      tracks: [SEED, { title: "Static Bloom", artist: "Kilo Harbor" }, { title: "Static Bloom (Duskline Remix)", artist: "Kilo Harbor" }],
    };
    const [static_] = rankChartNeighbours([chart], [SEED]);
    expect(static_.charts).toHaveLength(1);
    expect(chartReason(static_)).toBe("On Mara Vey's April chart with it");
  });

  it("merges neighbours a joint credit connects across charts", () => {
    const chart = (url: string, artist: string) => ({ url, name: url, curator: "Mara Vey", genre: null, date: "2026-04-28", tracks: [SEED, { title: "Fever Logic", artist }] });
    const ranked = rankChartNeighbours([chart("a", "Mara Vey"), chart("b", "Duskline"), chart("c", "Mara Vey & Duskline")], [SEED]);
    expect(ranked.map((n) => [n.title, n.charts.length, n.score])).toEqual([["Fever Logic", 3, 3]]);
  });

  it("ignores charts that don't contain the seed", () => {
    expect(rankChartNeighbours(BEATPORT_CHARTS, [{ title: "Unknown", artist: "Nobody" }])).toEqual([]);
  });

  it("mentions extra charts", () => {
    const charts = [{ name: "A", url: "a", curator: "X", date: null }, { name: "B", url: "b", curator: null, date: null }];
    expect(chartReason({ charts })).toBe("On X's chart “A” with it and 1 more chart");
  });
});

describe("releases", () => {
  it("parses Beatport key notation", () => {
    expect(beatportKey("A Minor")?.label).toBe("8A");
    expect(beatportKey("G♯ min")?.label).toBe("1A");
    expect(beatportKey("B♭ Major")?.label).toBe("6B");
    expect(beatportKey(null)).toBeNull();
  });

  it("finds the canonical release for a messy title and formats it with the mix", () => {
    const found = releaseFor({ title: "PRESSURE POINT (Radio 1 Rip)", artist: "Oto Ferro" }, BEATPORT_RELEASES);
    expect(found && releaseTitle(found)).toBe("Pressure Point (Extended Mix)");
    expect(releaseFor({ title: "Pressure Point", artist: "Someone Else" }, BEATPORT_RELEASES)).toBeNull();
  });
});
