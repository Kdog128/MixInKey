import { describe, expect, it } from "vitest";
import { exportTrack, LIST, SETTINGS } from "@/lib/export/export.fixture";
import { fileNameFor, filePathFor, kindFor, locationUri } from "@/lib/export/paths";
import { DEFAULT_EXPORT_SETTINGS } from "@/lib/export/settings";
import { AUDIO_EXTENSIONS } from "@/lib/library/scan";
import { locationPath } from "@/lib/rekordbox/parse";

const PATTERN = DEFAULT_EXPORT_SETTINGS.filenamePattern;
const [umoya, cafe, hold, hyperlink, acdc] = LIST.tracks;

describe("fileNameFor", () => {
  it.each([
    [umoya, PATTERN, "Amani Sol - Umoya (Extended Mix).mp3"],
    [cafe, PATTERN, "Ólafur Arnalds & 東京 - Café Nights Live & 'More'.mp3"],
    [hold, PATTERN, "Shy Margate - Hold the Light - Extended Mix.mp3"],
    [exportTrack({ title: "Umoya (Extended Mix)" }), PATTERN, "Amani Sol - Umoya (Extended Mix).mp3"],
    [acdc, PATTERN, "AC-DC - What Now- Live-Edit.mp3"],
    [hyperlink, "{bpm} - {key} - {artist} - {title}", "Dex Carrow, Kayla Strand - =HYPERLINK(http---evil) 🔥.mp3"],
    [umoya, "{bpm} - {key} - {artist} - {title}", "122 - 8A - Amani Sol - Umoya.mp3"],
    [exportTrack({ bpm: 121.6, camelot: null, musical_key: "F# minor" }), "{title} [{key}] {bpm}", "Umoya [11A] 122.mp3"],
    [exportTrack({ camelot: null, musical_key: null }), "[{key}] {title} ({mix})", "Umoya (Extended Mix).mp3"],
    [exportTrack({ mix: null }), "{artist} - {mix} - {title}", "Amani Sol - Umoya.mp3"],
    [exportTrack({ artist: "" }), PATTERN, "Umoya (Extended Mix).mp3"],
    [umoya, "{artist} - {title}.FLAC", "Amani Sol - Umoya.FLAC"],
    [umoya, "  {title}.aiff  ", "Umoya.aiff"],
    [umoya, "{title} feat. X", "Umoya feat. X.mp3"],
    [exportTrack({ title: "Line\nBreak\tTab\u0007" }), "{title}", "Line Break Tab.mp3"],
    [exportTrack({ title: "Cafe\u0301 Ole\u0301" }), "{title}", "Café Olé.mp3"],
    [exportTrack({ title: "...Baby One More Time..." }), "{title}", "Baby One More Time.mp3"],
    [exportTrack({ title: "???" }), "{title}", "Untitled.mp3"],
  ])("%#: %s", (track, pattern, name) => {
    expect(fileNameFor(track, pattern)).toBe(name);
    expect(fileNameFor(track, pattern)).toBe(fileNameFor(track, pattern).normalize("NFC"));
  });

  it("keeps every audio extension the library scan reads (.opus and .aifc too) instead of adding .mp3", () => {
    for (const extension of AUDIO_EXTENSIONS) expect(fileNameFor(umoya, `{title}.${extension}`)).toBe(`Umoya.${extension}`);
  });

  it("never leaves a path-hostile character", () => {
    const name = fileNameFor(exportTrack({ artist: 'A/B\\C:D*E?F"G<H>I|J', title: "\u0000x\u001f", mix: "<>" }), PATTERN);
    expect(name).toBe("A-B-C-DEFGHI-J - x.mp3");
    expect(name).not.toMatch(/[/\\:*?"<>|\u0000-\u001f]/);
  });
});

describe("filePathFor", () => {
  it("uses the library match's real path, else the pattern", () => {
    expect(filePathFor(umoya, SETTINGS)).toBe("/Users/dj/Music/Beatport/Amani Sol - Umoya (Extended Mix).mp3");
    expect(filePathFor(hold, SETTINGS)).toBe("/Users/dj/Music/Shy Margate - Hold the Light - Extended Mix.mp3");
  });

  it.each([
    ["/Users/dj/Music/", "/Users/dj/Music/Amani Sol - Umoya (Extended Mix).mp3"],
    ["/Users//dj/Music", "/Users/dj/Music/Amani Sol - Umoya (Extended Mix).mp3"],
    ["/", "/Amani Sol - Umoya (Extended Mix).mp3"],
    ["C:\\Users\\dj\\Music", "C:\\Users\\dj\\Music\\Amani Sol - Umoya (Extended Mix).mp3"],
    ["C:\\Users\\dj\\Music\\", "C:\\Users\\dj\\Music\\Amani Sol - Umoya (Extended Mix).mp3"],
    ["C:/Users/dj/Music", "C:\\Users\\dj\\Music\\Amani Sol - Umoya (Extended Mix).mp3"],
    ["E:\\", "E:\\Amani Sol - Umoya (Extended Mix).mp3"],
  ])("library folder %s", (libraryPath, path) => {
    expect(filePathFor(exportTrack(), { ...SETTINGS, libraryPath })).toBe(path);
  });

  it("joins a found relative path with the folder's separator", () => {
    const found = exportTrack({ libraryPath: "./Beatport//2024/Umoya.mp3" });
    expect(filePathFor(found, { ...SETTINGS, libraryPath: "D:\\DJ" })).toBe("D:\\DJ\\Beatport\\2024\\Umoya.mp3");
    expect(filePathFor(found, SETTINGS)).toBe("/Users/dj/Music/Beatport/2024/Umoya.mp3");
  });
});

describe("locationUri", () => {
  it.each([
    ["/Users/dj/Music/Amani Sol - Umoya.mp3", "file://localhost/Users/dj/Music/Amani%20Sol%20-%20Umoya.mp3"],
    ["C:\\Users\\dj\\Music\\Café 🔥.wav", "file://localhost/C:/Users/dj/Music/Caf%C3%A9%20%F0%9F%94%A5.wav"],
    ["C:/Music/東京 (Live).aiff", "file://localhost/C:/Music/%E6%9D%B1%E4%BA%AC%20(Live).aiff"],
    ["/M/a&b#c?d%e;f'g.mp3", "file://localhost/M/a%26b%23c%3Fd%25e%3Bf'g.mp3"],
  ])("%s → %s", (path, uri) => {
    expect(locationUri(path)).toBe(uri);
    expect(locationPath(uri)).toBe(path.replace(/\\/g, "/"));
  });

  it("keeps NFD names as found and round-trips them", () => {
    const path = "/Users/dj/Music/Cafe\u0301.mp3";
    expect(locationUri(path)).toBe("file://localhost/Users/dj/Music/Cafe%CC%81.mp3");
    expect(locationPath(locationUri(path))).toBe(path);
  });
});

describe("kindFor", () => {
  it.each([
    ["/a/b.mp3", "MP3 File"],
    ["C:\\a\\b.WAV", "WAV File"],
    ["/a/b.aif", "AIFF File"],
    ["/a/b.aiff", "AIFF File"],
    ["/a/b.m4a", "M4A File"],
    ["/a/b.flac", "FLAC File"],
    ["/a.b/c", ""],
  ])("%s → %j", (path, kind) => expect(kindFor(path)).toBe(kind));
});
