import { describe, expect, it } from "vitest";
import { BEATPORT_LIMIT, beatportSearchUrl, buyListHtml, buyListRows, toBuy } from "@/lib/export/buy-list";
import { parseCsv, toCsv } from "@/lib/export/csv";
import { exportTrack, LIST } from "@/lib/export/export.fixture";
import { fullTitle } from "@/lib/export/model";
import { decodeEntities } from "@/lib/rekordbox/xml";

const query = (url: string) => new URL(url).searchParams.get("q");
const VOID = new Set(["meta"]);

/** Tag-balance problems in an HTML page (void elements excepted). */
function unbalanced(html: string): string[] {
  const stack: string[] = [];
  const problems: string[] = [];
  for (const [, close, name] of html.replace(/^<!doctype html>/i, "").matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>/g)) {
    if (VOID.has(name)) continue;
    if (!close) stack.push(name);
    else if (stack.pop() !== name) problems.push(`</${name}>`);
  }
  return [...problems, ...stack.map((name) => `<${name}> left open`)];
}

describe("toBuy", () => {
  it("keeps every track the library match didn't find, in order", () => {
    expect(toBuy(LIST.tracks).map((t) => t.position)).toEqual([2, 3, 4, 5]);
    expect(toBuy([{ owned: null }, { owned: false }, { owned: true }])).toEqual([{ owned: null }, { owned: false }]);
  });
});

describe("beatportSearchUrl", () => {
  it.each([
    [LIST.tracks[0], "Amani Sol Umoya Extended Mix"],
    [LIST.tracks[2], "Shy Margate Hold the Light Extended Mix"],
    [LIST.tracks[3], 'Dex Carrow =HYPERLINK "http://evil" 🔥 Club Mix'],
    [exportTrack({ artist: "Chase & Status", title: "Baddadan (feat. IRAH)", mix: null }), "Chase & Status Baddadan feat. IRAH"],
    [exportTrack({ artist: "Amani Sol feat. Nia", mix: "" }), "Amani Sol Umoya"],
    [exportTrack({ title: "Umoya [Extended Mix]" }), "Amani Sol Umoya Extended Mix"],
  ])("searches tracks for %#", (track, q) => {
    const url = beatportSearchUrl(track);
    expect(url.startsWith("https://www.beatport.com/search/tracks?q=")).toBe(true);
    expect(query(url)).toBe(q);
  });

  it("percent-encodes the query", () => {
    expect(beatportSearchUrl(exportTrack({ artist: "Ólafur & Co", title: "Café #1?", mix: null }))).toBe(
      "https://www.beatport.com/search/tracks?q=%C3%93lafur%20%26%20Co%20Caf%C3%A9%20%231%3F"
    );
  });
});

describe("buyListHtml", () => {
  const html = buyListHtml(LIST, "DJ KYN");

  it("is a standalone page: balanced tags, no scripts, no external assets", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(unbalanced(html)).toEqual([]);
    expect(html).not.toMatch(/<script|<link|<img|<iframe|\bsrc=|url\(|@import|\son\w+=/i);
  });

  it("heads with the DJ, the list and how many to buy", () => {
    expect(html).toContain('<p class="dj">DJ KYN</p>\n<h1>Friday at The Blue Light</h1>');
    expect(html).toContain("<title>Buy list · Friday at The Blue Light</title>");
    expect(html).toContain("<strong>4 to buy</strong> · 1 of 5 already in your library");
  });

  it("says why it's search links: Beatport has no public API for carts or wishlists", () => {
    expect(BEATPORT_LIMIT).toMatch(/no public API .* cart or wishlist/);
    expect(html).toContain(`<footer>Exported from MixInKey. ${BEATPORT_LIMIT}</footer>`);
  });

  it("has one Beatport link per track to buy, opening a new tab", () => {
    const links = [...html.matchAll(/<a href="([^"]*)" target="_blank" rel="noopener" aria-label="([^"]*)">Search Beatport/g)];
    const tracks = toBuy(LIST.tracks);
    expect(links.map((m) => decodeEntities(m[1]))).toEqual(tracks.map(beatportSearchUrl));
    expect(links.map((m) => decodeEntities(m[2]))).toEqual(tracks.map((t) => `Search Beatport for ${t.artist} – ${fullTitle(t)}`));
    expect(html.match(/<a /g)).toHaveLength(tracks.length);
  });

  it("escapes every text and reads back each row", () => {
    expect(html).not.toContain("<Nights>");
    expect(html).not.toContain("<Live>");
    const rows = [...html.matchAll(/<li><span class="pos">(\d+)<\/span><span class="track"><span class="artist">([^<]*)<\/span> – ([^<]*)<\/span><span class="meta">([^<]*)<\/span>/g)];
    expect(rows.map(([, pos, artist, title, meta]) => [pos, decodeEntities(artist), decodeEntities(title), meta])).toEqual([
      ["2", "Ólafur Arnalds & 東京", `Café <Nights> "Live" & 'More'`, "121.5 BPM · 8A"],
      ["3", "Shy Margate", "Hold the Light - Extended Mix", "124 BPM · 9A"],
      ["4", "Dex Carrow, Kayla Strand", '=HYPERLINK("http://evil") 🔥 (Club Mix)', ""],
      ["5", "AC/DC", "What? *Now*: <Live>|Edit", "128 BPM · 9A"],
    ]);
  });

  it("lists every track and says so when the library wasn't scanned", () => {
    const unscanned = { ...LIST, tracks: LIST.tracks.map((t) => ({ ...t, owned: null })) };
    const page = buyListHtml(unscanned, "");
    expect(page).toContain("<strong>5 to buy</strong> · library not scanned, so every track is listed");
    expect(page).not.toContain('class="dj"');
    expect(page.match(/<li>/g)).toHaveLength(5);
  });

  it("says when there's nothing to buy, or nothing in the list", () => {
    const owned = buyListHtml({ name: "All mine", tracks: [exportTrack({ owned: true })] }, "DJ KYN");
    expect(owned).toContain("<strong>0 to buy</strong> · 1 of 1 already in your library");
    expect(owned).toContain("Nothing to buy: every track is in your library.");
    expect(owned).not.toContain("<ul>");
    const empty = buyListHtml({ name: "", tracks: [] }, "DJ KYN");
    expect(empty).toContain("<h1>MixInKey set</h1>\n<p class=\"count\"><strong>0 to buy</strong></p>");
    expect(empty).toContain("This list has no tracks yet.");
    expect(unbalanced(empty)).toEqual([]);
  });

  it("escapes the DJ and list names", () => {
    const page = buyListHtml({ name: `<script>alert("x")</script>`, tracks: [] }, "DJ <K&N>");
    expect(page).not.toContain("<script>");
    expect(page).toContain("<h1>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</h1>");
    expect(page).toContain('<p class="dj">DJ &lt;K&amp;N&gt;</p>');
  });
});

describe("buyListRows", () => {
  it("has a header and a row per track to buy, and survives a CSV round trip", () => {
    const rows = buyListRows(LIST);
    expect(rows[0]).toEqual(["Position", "Artist", "Title", "Mix", "BPM", "Camelot", "Beatport search"]);
    expect(rows.slice(1).map((r) => r.slice(0, 6))).toEqual([
      ["2", "Ólafur Arnalds & 東京", `Café <Nights> "Live" & 'More'`, "", "121.5", "8A"],
      ["3", "Shy Margate", "Hold the Light - Extended Mix", "Extended Mix", "124", "9A"],
      ["4", "Dex Carrow, Kayla Strand", '=HYPERLINK("http://evil") 🔥', "Club Mix", "", ""],
      ["5", "AC/DC", "What? *Now*: <Live>|Edit", "", "128", "9A"],
    ]);
    const back = parseCsv(toCsv(rows));
    expect(back[3][2]).toBe(`'=HYPERLINK("http://evil") 🔥`);
    expect(back.map((r) => r.filter((_, i) => i !== 2))).toEqual(rows.map((r) => r.filter((_, i) => i !== 2)));
  });
});
