import { describe, expect, it } from "vitest";
import { exportTrack, LIST, NOW, SETTINGS } from "@/lib/export/export.fixture";
import { filePathFor } from "@/lib/export/paths";
import { rekordboxXml } from "@/lib/export/rekordbox";
import { rekordboxFormatProblems, xmlSyntaxProblems } from "@/lib/rekordbox/format.fixture";
import { locationPath, parseRekordboxXml } from "@/lib/rekordbox/parse";

const valid = (xml: string) => {
  expect(xmlSyntaxProblems(xml)).toEqual([]);
  expect(rekordboxFormatProblems(xml)).toEqual([]);
  return parseRekordboxXml(xml);
};

describe("rekordboxXml", () => {
  const xml = rekordboxXml(LIST, SETTINGS, NOW);
  const library = valid(xml);

  it("writes each track with the documented attributes in the documented order", () => {
    expect(xml).toContain(
      '<TRACK TrackID="1" Name="Umoya (Extended Mix)" Artist="Amani Sol" Genre="Afro House" Kind="MP3 File" TotalTime="372" AverageBpm="122.00" DateAdded="2026-12-09" Comments="MixInKey · Friday at The Blue Light" Location="file://localhost/Users/dj/Music/Beatport/Amani%20Sol%20-%20Umoya%20(Extended%20Mix).mp3" Tonality="8A" Mix="Extended Mix"/>'
    );
    expect(library.product).toEqual({ name: "MixInKey", version: "1.0", company: "MixInKey" });
  });

  it("parses back: names with the mix credit once, BPM, Camelot, durations, unknowns left out", () => {
    expect(library.tracks.map((t) => [t.trackId, t.name, t.artist, t.bpm, t.camelot, t.durationSeconds, t.mix])).toEqual([
      ["1", "Umoya (Extended Mix)", "Amani Sol", 122, "8A", 372, "Extended Mix"],
      ["2", `Café <Nights> "Live" & 'More'`, "Ólafur Arnalds & 東京", 121.5, "8A", 372, ""],
      ["3", "Hold the Light - Extended Mix", "Shy Margate", 124, "9A", 372, "Extended Mix"],
      ["4", '=HYPERLINK("http://evil") 🔥 (Club Mix)', "Dex Carrow, Kayla Strand", null, null, null, "Club Mix"],
      ["5", "What? *Now*: <Live>|Edit", "AC/DC", 128, "9A", 372, ""],
    ]);
    expect(Object.keys(library.tracks[3].attributes)).not.toContain("AverageBpm");
    expect(Object.keys(library.tracks[3].attributes)).not.toContain("Tonality");
    expect(Object.keys(library.tracks[3].attributes)).not.toContain("TotalTime");
    expect(library.tracks[1].attributes.AverageBpm).toBe("121.50");
  });

  it("points every Location at the file path the other exports use", () => {
    LIST.tracks.forEach((track, i) => expect(locationPath(library.tracks[i].location!)).toBe(filePathFor(track, SETTINGS)));
    expect(library.tracks[4].location).toBe("file://localhost/Users/dj/Music/AC-DC%20-%20What%20Now-%20Live-Edit.mp3");
  });

  it("puts one playlist named after the list in the DJ's folder, every key resolved", () => {
    expect(library.playlists).toHaveLength(1);
    expect(library.playlists[0]).toMatchObject({ name: "Friday at The Blue Light", path: ["DJ KYN"], missing: 0 });
    expect(library.playlists[0].tracks.map((t) => t.trackId)).toEqual(["1", "2", "3", "4", "5"]);
    expect(xml).toMatch(/<NODE Type="1" Name="Friday at The Blue Light" KeyType="0" Entries="5">/);
  });

  it("puts the playlist under ROOT without a DJ name", () => {
    const parsed = valid(rekordboxXml(LIST, { ...SETTINGS, djName: " " }, NOW));
    expect(parsed.playlists[0]).toMatchObject({ path: [], name: "Friday at The Blue Light" });
  });

  it("writes Windows Locations for a Windows library folder", () => {
    const settings = { ...SETTINGS, libraryPath: "C:\\Users\\dj\\Music\\" };
    const parsed = valid(rekordboxXml(LIST, settings, NOW));
    expect(parsed.tracks[1].location).toBe("file://localhost/C:/Users/dj/Music/%C3%93lafur%20Arnalds%20%26%20%E6%9D%B1%E4%BA%AC%20-%20Caf%C3%A9%20Nights%20Live%20%26%20'More'.mp3");
    expect(locationPath(parsed.tracks[1].location!)).toBe(filePathFor(LIST.tracks[1], settings).replace(/\\/g, "/"));
  });

  it("escapes XML specials in the list and DJ names, and keeps album, first genre, year and kind", () => {
    const track = exportTrack({ album: "Sol & Moon", release_date: "2023-05-05", genres: ["Afro House", "Deep"], libraryPath: "Sol/Umoya.AIF" });
    const parsed = valid(rekordboxXml({ name: `Late <"Night"> & 'Day'`, tracks: [track] }, { ...SETTINGS, djName: "DJ <K&N>" }, NOW));
    expect(parsed.playlists[0]).toMatchObject({ name: `Late <"Night"> & 'Day'`, path: ["DJ <K&N>"] });
    expect(parsed.tracks[0]).toMatchObject({ album: "Sol & Moon", genre: "Afro House", year: 2023 });
    expect(parsed.tracks[0].attributes).toMatchObject({ Kind: "AIFF File", Comments: `MixInKey · Late <"Night"> & 'Day'` });
  });

  it("writes a valid file for an empty list", () => {
    const parsed = valid(rekordboxXml({ name: "", tracks: [] }, SETTINGS, NOW));
    expect(parsed.tracks).toEqual([]);
    expect(parsed.playlists).toMatchObject([{ name: "MixInKey set", path: ["DJ KYN"], tracks: [], missing: 0 }]);
  });

  it("writes a 500-track list that parses back in order", () => {
    const tracks = Array.from({ length: 500 }, (_, i) => exportTrack({ position: i + 1, title: `Track ${i + 1}`, bpm: 120 + (i % 10) }));
    const started = performance.now();
    const parsed = valid(rekordboxXml({ name: "Marathon", tracks }, SETTINGS, NOW));
    expect(performance.now() - started).toBeLessThan(1500);
    expect(parsed.tracks).toHaveLength(500);
    expect(parsed.playlists[0].tracks.map((t) => t.name)).toEqual(tracks.map((t) => `Track ${t.position} (Extended Mix)`));
  });
});
