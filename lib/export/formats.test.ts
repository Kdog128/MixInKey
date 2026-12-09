import { describe, expect, it } from "vitest";
import { beatportSearchUrl, toBuy } from "@/lib/export/buy-list";
import { parseCsv } from "@/lib/export/csv";
import { exportTrack, LIST, NOW, SETTINGS } from "@/lib/export/export.fixture";
import { exportList } from "@/lib/export/formats";
import { parseM3u8 } from "@/lib/export/m3u8";
import type { ExportFormat, ExportList } from "@/lib/export/model";
import { filePathFor } from "@/lib/export/paths";
import { rekordboxFormatProblems, xmlSyntaxProblems } from "@/lib/rekordbox/format.fixture";
import { parseRekordboxXml } from "@/lib/rekordbox/parse";

const FORMATS: ExportFormat[] = ["rekordbox", "m3u8", "csv", "buylist-html", "buylist-csv"];
const BOM = "\uFEFF";

describe("exportList", () => {
  it.each([
    ["rekordbox", "friday-at-the-blue-light.rekordbox.xml", "application/xml"],
    ["m3u8", "friday-at-the-blue-light.m3u8", "audio/x-mpegurl"],
    ["csv", "friday-at-the-blue-light.csv", "text/csv;charset=utf-8"],
    ["buylist-html", "friday-at-the-blue-light-buy-list.html", "text/html;charset=utf-8"],
    ["buylist-csv", "friday-at-the-blue-light-buy-list.csv", "text/csv;charset=utf-8"],
  ] as const)("%s → %s (%s)", (format, filename, mime) => {
    expect(exportList(format, LIST, SETTINGS, NOW)).toMatchObject({ format, filename, mime });
  });

  it.each([
    ["Café — Ólafur's Night!", "cafe-olafur-s-night"],
    ["  ** 2026 / NYE **  ", "2026-nye"],
    ["東京 🔥", "mixinkey-set"],
    ["", "mixinkey-set"],
    [`${"a".repeat(59)} b`, "a".repeat(59)],
  ])("names the file after %j", (name, slug) => {
    expect(exportList("m3u8", { ...LIST, name }, SETTINGS, NOW).filename).toBe(`${slug}.m3u8`);
  });

  it("dates the Rekordbox file today when no time is given", () => {
    const xml = exportList("rekordbox", LIST, SETTINGS).text;
    expect(xml).toMatch(/DateAdded="\d{4}-\d{2}-\d{2}"/);
  });
});

describe("the set CSV", () => {
  const { text } = exportList("csv", LIST, SETTINGS, NOW);
  const [header, ...rows] = parseCsv(text);
  const column = (name: string) => rows.map((row) => row[header.indexOf(name)]);

  it("starts with a byte-order mark for Excel, uses CRLF, and every row has every column", () => {
    expect(text.startsWith(BOM)).toBe(true);
    expect(text.replace(/\r\n/g, "").includes("\n")).toBe(false);
    expect(header).toHaveLength(23);
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.length === header.length)).toBe(true);
  });

  it("parses back every field", () => {
    expect(header).toEqual([
      "Position", "Title", "Artist", "Mix", "Album", "BPM", "Key", "Camelot", "Energy", "Danceability", "Duration (s)", "Genres",
      "Release date", "Popularity", "Confidence", "Sources", "Preview URL", "Spotify ID", "ISRC", "Library", "Beatport search",
      "Transition to next", "File path",
    ]);
    expect(rows[0]).toEqual([
      "1", "Umoya", "Amani Sol", "Extended Mix", "", "122", "Am", "8A", "0.62", "0.8", "372", "Afro House; Deep House", "", "", "high",
      "Beatport; reccobeats", "https://p.example/umoya.mp3", "sp-umoya", "", "owned", beatportSearchUrl(LIST.tracks[0]), "Smooth Mix",
      "/Users/dj/Music/Beatport/Amani Sol - Umoya (Extended Mix).mp3",
    ]);
    expect(column("Title")).toEqual(["Umoya", `Café <Nights> "Live" & 'More'`, "Hold the Light - Extended Mix", `'=HYPERLINK("http://evil") 🔥`, "What? *Now*: <Live>|Edit"]);
    expect(column("Artist")).toEqual(LIST.tracks.map((t) => t.artist));
    expect(column("BPM")).toEqual(["122", "121.5", "124", "", "128"]);
    expect(column("Key")).toEqual(["Am", "Am", "Em", "", "Em"]);
    expect(column("Camelot")).toEqual(["8A", "8A", "9A", "", "9A"]);
    expect(column("Library")).toEqual(["owned", "missing", "missing", "", "missing"]);
    expect(column("Transition to next")).toEqual(["Smooth Mix", "Smooth Mix", "", "", ""]);
    expect(column("Spotify ID")).toEqual(["sp-umoya", "sp-cafe", "sp-hold", "", "sp-acdc"]);
    expect(column("File path")).toEqual(LIST.tracks.map((t) => filePathFor(t, SETTINGS)));
    expect(column("Beatport search")).toEqual(LIST.tracks.map(beatportSearchUrl));
  });
});

describe("the M3U8", () => {
  const { text } = exportList("m3u8", LIST, SETTINGS, NOW);

  it("is UTF-8 without a byte-order mark, LF-terminated", () => {
    expect(text.startsWith("#EXTM3U\n#PLAYLIST:DJ KYN — Friday at The Blue Light\n#EXTINF:372,Amani Sol - Umoya (Extended Mix)\n")).toBe(true);
    expect(text).not.toContain("\r");
  });

  it("parses back the title, lengths, labels and absolute paths", () => {
    expect(parseM3u8(text)).toEqual({
      title: "DJ KYN — Friday at The Blue Light",
      entries: [
        { seconds: 372, label: "Amani Sol - Umoya (Extended Mix)", path: "/Users/dj/Music/Beatport/Amani Sol - Umoya (Extended Mix).mp3" },
        { seconds: 372, label: `Ólafur Arnalds & 東京 - Café <Nights> "Live" & 'More'`, path: "/Users/dj/Music/Ólafur Arnalds & 東京 - Café Nights Live & 'More'.mp3" },
        { seconds: 372, label: "Shy Margate - Hold the Light - Extended Mix", path: "/Users/dj/Music/Shy Margate - Hold the Light - Extended Mix.mp3" },
        { seconds: null, label: 'Dex Carrow, Kayla Strand - =HYPERLINK("http://evil") 🔥 (Club Mix)', path: "/Users/dj/Music/Dex Carrow, Kayla Strand - =HYPERLINK(http---evil) 🔥 (Club Mix).mp3" },
        { seconds: 372, label: "AC/DC - What? *Now*: <Live>|Edit", path: "/Users/dj/Music/AC-DC - What Now- Live-Edit.mp3" },
      ],
    });
  });

  it("uses Windows paths for a Windows library and drops the DJ from the title when unset", () => {
    const parsed = parseM3u8(exportList("m3u8", LIST, { ...SETTINGS, libraryPath: "C:/DJ", djName: "" }, NOW).text);
    expect(parsed.title).toBe("Friday at The Blue Light");
    expect(parsed.entries[0].path).toBe("C:\\DJ\\Beatport\\Amani Sol - Umoya (Extended Mix).mp3");
  });
});

describe("the buy list CSV", () => {
  it("starts with a byte-order mark and parses back one row per track to buy", () => {
    const { text } = exportList("buylist-csv", LIST, SETTINGS, NOW);
    expect(text.startsWith(BOM)).toBe(true);
    const [header, ...rows] = parseCsv(text);
    expect(header).toEqual(["Position", "Artist", "Title", "Mix", "BPM", "Camelot", "Beatport search"]);
    expect(rows.map((r) => [r[0], r[6]])).toEqual(toBuy(LIST.tracks).map((t) => [String(t.position), beatportSearchUrl(t)]));
  });
});

describe("every format", () => {
  const big: ExportList = {
    name: "Marathon",
    tracks: Array.from({ length: 500 }, (_, i) => exportTrack({ position: i + 1, title: `Track ${i + 1}`, bpm: 118 + (i % 12), camelot: `${(i % 12) + 1}A`, owned: i % 3 === 0 })),
  };

  it("handles a 500-track list", () => {
    const started = performance.now();
    const files = Object.fromEntries(FORMATS.map((format) => [format, exportList(format, big, SETTINGS, NOW).text]));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(rekordboxFormatProblems(files.rekordbox)).toEqual([]);
    expect(parseRekordboxXml(files.rekordbox).playlists[0].tracks).toHaveLength(500);
    expect(parseM3u8(files.m3u8).entries).toHaveLength(500);
    expect(parseCsv(files.csv)).toHaveLength(501);
    expect(parseCsv(files["buylist-csv"])).toHaveLength(1 + 333);
    expect(files["buylist-html"].match(/<li>/g)).toHaveLength(333);
  });

  it("handles an empty list", () => {
    const empty: ExportList = { name: "", tracks: [] };
    const file = (format: ExportFormat) => exportList(format, empty, SETTINGS, NOW);
    expect(xmlSyntaxProblems(file("rekordbox").text)).toEqual([]);
    expect(rekordboxFormatProblems(file("rekordbox").text)).toEqual([]);
    expect(file("m3u8").text).toBe("#EXTM3U\n#PLAYLIST:DJ KYN\n");
    expect(parseCsv(file("csv").text)).toHaveLength(1);
    expect(parseCsv(file("buylist-csv").text)).toHaveLength(1);
    expect(file("buylist-html").text).toContain("This list has no tracks yet.");
    expect(FORMATS.map((format) => file(format).filename)).toEqual([
      "mixinkey-set.rekordbox.xml", "mixinkey-set.m3u8", "mixinkey-set.csv", "mixinkey-set-buy-list.html", "mixinkey-set-buy-list.csv",
    ]);
  });
});
