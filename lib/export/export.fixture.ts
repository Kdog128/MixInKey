/**
 * Test fixture: a five-track list with every edge the exports must survive
 * (owned with a real path, XML/HTML specials, unicode and emoji, mix already
 * in the title, missing BPM/key/duration, a formula-looking title,
 * path-hostile characters), the settings and a fixed `now`.
 */
import type { ExportList, ExportSettings, ExportTrack } from "@/lib/export/model";
import { emptyTrack } from "@/lib/track";

export function exportTrack(over: Partial<ExportTrack> = {}): ExportTrack {
  return {
    ...emptyTrack(),
    spotify_id: "sp-umoya",
    title: "Umoya",
    artist: "Amani Sol",
    mix: "Extended Mix",
    bpm: 122,
    camelot: "8A",
    musical_key: "Am",
    duration_ms: 372_400,
    genres: ["Afro House", "Deep House"],
    position: 1,
    owned: null,
    libraryPath: null,
    ...over,
  };
}

export const SETTINGS: ExportSettings = { libraryPath: "/Users/dj/Music", filenamePattern: "{artist} - {title} ({mix}).mp3", djName: "DJ KYN" };

/** 2026-12-09 21:30 local time. */
export const NOW = new Date(2026, 11, 9, 21, 30);

export const LIST: ExportList = {
  name: "Friday at The Blue Light",
  tracks: [
    exportTrack({ position: 1, owned: true, libraryPath: "Beatport/Amani Sol - Umoya (Extended Mix).mp3", energy: 0.62, danceability: 0.8, confidence: "high", sources: [{ kind: "web", label: "Beatport", url: "https://www.beatport.com/track/umoya/1" }, { kind: "provider", label: "reccobeats" }], preview_url: "https://p.example/umoya.mp3" }),
    exportTrack({ position: 2, spotify_id: "sp-cafe", title: `Café <Nights> "Live" & 'More'`, artist: "Ólafur Arnalds & 東京", mix: "", bpm: 121.5, camelot: null, musical_key: "A minor", owned: false, genres: ["Deep House"] }),
    exportTrack({ position: 3, spotify_id: "sp-hold", title: "Hold the Light - Extended Mix", artist: "Shy Margate", mix: "Extended Mix", bpm: 124, camelot: "9A", musical_key: "Em", owned: false, genres: [] }),
    exportTrack({ position: 4, spotify_id: null, title: '=HYPERLINK("http://evil") 🔥', artist: "Dex Carrow, Kayla Strand", mix: "Club Mix", bpm: null, camelot: null, musical_key: null, duration_ms: null, owned: null }),
    exportTrack({ position: 5, spotify_id: "sp-acdc", title: "What? *Now*: <Live>|Edit", artist: "AC/DC", mix: null, bpm: 128, camelot: "9A", owned: false }),
  ],
};
