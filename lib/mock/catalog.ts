/**
 * Mock fixture catalog: ~100 invented house / UK garage / Afro house / disco
 * tracks that every mock provider draws from, so providers mostly agree.
 *
 * Used by `lib/mock/providers/*` (to build API-shaped responses), the mock DB
 * seed (`lib/mock/db/seed.ts`) and the artwork route. Artists and titles are
 * fictional; BPM/key are plausible for the genre.
 *
 * Deliberate imperfections, so the real pipeline is exercised:
 * - `missing`: providers that don't know a track (negative caching, Essentia
 *   fallback via the Deezer preview clip, and fully-unknown tracks).
 * - `overrides`: a provider reports a different BPM/key (off by a few BPM,
 *   half/double time, a relative or adjacent key) — for confidence scoring.
 *
 * Key exports: `MOCK_TRACKS`, `MOCK_ARTISTS`, `findTrackById`, `findTrackByIsrc`,
 * `findTrackByAlbumId`, `searchTracks`, `matchTrack`, `providerView`,
 * `normalizeText`, `pitchClassAndMode`, `MOCK_AUDIO_CLIPS`.
 */
import { getCamelotKey, parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";

export type MockProviderName =
  | "spotify"
  | "itunes"
  | "reccobeats"
  | "getsongbpm"
  | "soundnet"
  | "musicbrainz"
  | "lastfm"
  | "deezer";

/** Synthesized preview clips in `public/mock/audio/` (see scripts/generate-mock-audio.mjs). */
export const MOCK_AUDIO_CLIPS = {
  "deep-house-122-am": { bpm: 122, camelot: "8A" },
  "afro-house-124-fsm": { bpm: 124, camelot: "11A" },
  "disco-house-128-c": { bpm: 128, camelot: "8B" },
  "ukg-shuffle-132-dm": { bpm: 132, camelot: "7A" },
} as const;

export type MockAudioClip = keyof typeof MOCK_AUDIO_CLIPS;

export interface MockArtist {
  id: string;
  name: string;
  genres: string[];
  country: string;
  popularity: number;
  followers: number;
  /** Last.fm tags, or null when Last.fm doesn't know the artist. */
  lastfmTags: string[] | null;
}

export interface ProviderReading {
  bpm: number;
  camelot: CamelotKey;
}

export interface MockTrack {
  /** 22-char Spotify-style id. */
  id: string;
  title: string;
  artists: MockArtist[];
  album: { id: string; name: string; type: "single" | "album"; releaseDate: string };
  bpm: number;
  camelot: CamelotKey;
  popularity: number;
  durationMs: number;
  explicit: boolean;
  isrc: string;
  mbid: string;
  deezerId: number;
  itunesId: number;
  energy: number;
  danceability: number;
  valence: number;
  genres: string[];
  clip: MockAudioClip;
  missing: ReadonlySet<MockProviderName>;
  /** True when the mock DB seed puts this track in `tracks_cache`. */
  seedCached: boolean;
  overrides: Partial<Record<MockProviderName, Partial<{ bpm: number; key: string }>>>;
}

// ─── Deterministic ids ───────────────────────────────────────────────────────

function fnv1a(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Stable pseudo-random integer stream for a string. */
export function hashInts(input: string, count: number): number[] {
  const out: number[] = [];
  let seed = 0x811c9dc5;
  for (let i = 0; i < count; i++) {
    seed = fnv1a(`${input}#${i}`, seed);
    out.push(seed);
  }
  return out;
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function spotifyId(kind: string, key: string): string {
  return hashInts(`${kind}:${key}`, 22)
    .map((n) => BASE62[n % 62])
    .join("");
}

function uuidFrom(key: string): string {
  const hex = hashInts(key, 4)
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
  const variant = "89ab"[Number.parseInt(hex[16], 16) % 4];
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ─── Text helpers ────────────────────────────────────────────────────────────

/** Lowercase, strip diacritics and punctuation — shared by every fixture matcher. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Title without "(feat. …)" or " - Extended Mix"-style suffixes. */
export function baseTitle(title: string): string {
  return title
    .replace(/\s*[(\[](feat\.|ft\.|with)[^)\]]*[)\]]/gi, "")
    .replace(/\s+-\s+.*(mix|edit|dub|version)$/i, "")
    .trim();
}

export function pitchClassAndMode(camelot: CamelotKey): { pitch: number; mode: 0 | 1 } {
  for (let pitch = 0; pitch < 12; pitch++) {
    for (const mode of [0, 1] as const) {
      if (getCamelotKey(pitch, mode)?.label === camelot.label) return { pitch, mode };
    }
  }
  throw new Error(`Unknown Camelot key ${camelot.label}`);
}

// ─── Raw data ────────────────────────────────────────────────────────────────

type ArtistRow = [name: string, genres: string[], country: string, popularity: number, lastfm: boolean];

const ARTIST_ROWS = {
  marlowe: ["Marlowe Vance", ["deep house", "lo-fi house"], "US", 52, true],
  odessa: ["Odessa Kline", ["house", "vocal house"], "US", 61, true],
  velvet: ["Velvet Arcade", ["nu disco", "indie dance"], "GB", 47, true],
  saffron: ["Saffron Hill", ["deep house", "soulful house"], "GB", 44, true],
  ezra: ["Ezra Holm", ["tech house", "minimal tech house"], "NL", 58, true],
  luca: ["Luca Moretti", ["piano house", "italo house"], "IT", 39, true],
  nadia: ["Nadia Brightwater", ["vocal house", "soulful house"], "US", 55, true],
  lantern: ["The Lantern Society", ["deep house", "organic house"], "DE", 41, true],
  kito: ["Kito Reyes", ["tech house", "latin house"], "US", 63, true],
  june: ["June Halloway", ["house", "chicago house"], "US", 36, true],
  dex: ["Dex Carrow", ["uk garage", "2-step"], "GB", 57, true],
  shy: ["Shy Margate", ["uk garage", "2-step"], "GB", 49, true],
  tiller: ["Tiller & Rook", ["speed garage", "bassline"], "GB", 42, true],
  mo: ["Mo Bassington", ["bassline", "uk garage"], "GB", 38, true],
  kayla: ["Kayla Strand", ["uk garage", "vocal house"], "GB", 59, true],
  quay: ["South Quay Sound", ["uk garage", "2-step"], "GB", 27, false],
  rina: ["Rina Okoro", ["uk garage", "uk funky"], "GB", 45, true],
  amani: ["Amani Sol", ["afro house", "deep afro house"], "ZA", 56, true],
  zuri: ["Zuri Nkosana", ["afro house", "organic house"], "ZA", 48, true],
  lagos: ["Lagos Lowlight", ["afro house", "afrobeats"], "NG", 53, true],
  kofi: ["Kofi Mensah-Lane", ["afro house", "organic house"], "GH", 34, true],
  sibu: ["Sibu Mahlangu", ["afro tech", "afro house"], "ZA", 46, true],
  nala: ["Nala Dube", ["afro house", "vocal house"], "ZA", 40, false],
  gloria: ["Gloria Starling", ["disco house", "nu disco"], "US", 60, true],
  pagoda: ["The Midnight Pagoda", ["nu disco", "cosmic disco"], "FR", 43, true],
  roller: ["Roller Union", ["disco", "funk"], "US", 37, true],
  dolores: ["Dolores Mirage", ["disco house", "italo disco"], "IT", 41, true],
  paloma: ["Paloma Ferro", ["nu disco", "balearic"], "ES", 33, true],
  felix: ["Felix Ambrose", ["french house", "filter house"], "FR", 50, true],
  hollis: ["Hollis & Grey", ["soulful house", "gospel house"], "GB", 39, true],
} satisfies Record<string, ArtistRow>;

type ArtistKey = keyof typeof ARTIST_ROWS;

interface RowOptions {
  album?: string;
  albumType?: "album";
  explicit?: boolean;
  missing?: MockProviderName[];
  overrides?: MockTrack["overrides"];
  clip?: MockAudioClip;
}

type TrackRow = [
  title: string,
  artists: ArtistKey[],
  bpm: number,
  camelot: string,
  released: string,
  popularity: number,
  duration: string,
  options?: RowOptions,
];

/** Unknown to the fast providers → MusicBrainz finds the recording, AcousticBrainz 404s, Essentia decides. */
const ESSENTIA_ONLY: MockProviderName[] = ["reccobeats", "getsongbpm", "soundnet"];
/** Unknown everywhere except Spotify/iTunes → BPM/key stays unavailable. */
const UNKNOWN_EVERYWHERE: MockProviderName[] = [
  "reccobeats",
  "getsongbpm",
  "soundnet",
  "musicbrainz",
  "deezer",
  "lastfm",
];

const TRACK_ROWS: TrackRow[] = [
  // Deep house
  ["Low Tide Signals", ["marlowe"], 121, "8A", "2021-04-16", 48, "6:12"],
  ["Glasshouse", ["marlowe"], 122, "9A", "2023-02-10", 55, "6:40", { album: "Glasshouse EP" }],
  ["Late Checkout", ["marlowe"], 123, "3A", "2023-02-10", 41, "6:05", { album: "Glasshouse EP" }],
  ["After the Static", ["marlowe"], 120, "7A", "2023-02-10", 37, "7:02", { album: "Glasshouse EP", missing: ["reccobeats"] }],
  ["Paper Lanterns", ["lantern"], 118, "10A", "2019-09-06", 44, "7:18"],
  ["Moss & Marble", ["lantern"], 119, "11A", "2020-05-22", 39, "6:51", { missing: ["reccobeats", "soundnet"] }],
  ["Night Garden", ["lantern", "nala"], 120, "12A", "2022-07-01", 46, "6:33"],
  ["Blue Hour Drive", ["lantern"], 117, "2B", "2024-03-15", 35, "6:20"],
  ["Salt on the Window", ["saffron"], 122, "8A", "2022-10-14", 43, "6:27", { missing: ESSENTIA_ONLY, clip: "deep-house-122-am" }],
  ["Copper Skies", ["saffron"], 123, "4A", "2021-11-05", 47, "6:44"],
  ["Slow Bloom (feat. Nadia Brightwater)", ["saffron", "nadia"], 121, "5A", "2024-06-21", 52, "6:58"],
  // House / vocal house
  ["Hold the Light - Extended Mix", ["odessa"], 124, "8B", "2023-08-25", 66, "6:15", { overrides: { soundnet: { key: "8A" } } }],
  ["Somebody Like You Tonight", ["odessa"], 125, "9B", "2024-01-19", 71, "3:21"],
  ["Midnight Telephone", ["odessa"], 124, "4A", "2022-04-08", 58, "6:02"],
  ["Body Language - Club Mix", ["odessa"], 126, "12A", "2025-02-14", 62, "5:48", { missing: ["reccobeats"] }],
  ["Higher Ground Again", ["nadia"], 123, "6A", "2021-06-11", 54, "6:36"],
  ["Let It Rain Down", ["nadia"], 122, "11B", "2020-03-27", 50, "7:10"],
  ["Sunday Testimony", ["nadia"], 120, "5B", "2019-11-29", 45, "6:48"],
  ["Warehouse Prayer", ["june"], 125, "7A", "2018-10-12", 33, "6:30"],
  ["Jack the Groove", ["june"], 126, "9A", "2020-08-14", 38, "5:55"],
  ["Chicago Postcard", ["june"], 124, "1A", "2022-12-02", 31, "6:09", { missing: ["reccobeats", "soundnet"] }],
  ["Garden State of Mind", ["june"], 124, "2A", "2025-05-30", 29, "6:14"],
  ["Piano in the Rain", ["luca"], 124, "8B", "2021-02-19", 42, "6:22"],
  ["Riviera Nights", ["luca"], 123, "10B", "2023-06-09", 46, "5:59"],
  ["Amore Sintetico", ["luca"], 122, "6A", "2019-04-05", 34, "6:41"],
  ["Piano Confessional", ["luca"], 125, "11B", "2025-09-12", 40, "6:03"],
  ["Brighter Days Ahead", ["hollis"], 122, "11B", "2020-10-23", 43, "7:04"],
  ["Testify", ["hollis"], 123, "12B", "2022-05-13", 47, "6:26"],
  ["Keep Me Lifted (feat. Nadia Brightwater)", ["hollis", "nadia"], 124, "1B", "2024-09-20", 51, "6:12"],
  // Tech house
  ["Rubber Floor", ["ezra"], 126, "7A", "2023-04-28", 64, "6:08", { overrides: { getsongbpm: { bpm: 124 } } }],
  ["Backroom Ritual", ["ezra"], 127, "8A", "2022-09-16", 59, "6:20"],
  ["Tension Wire", ["ezra"], 128, "4A", "2024-02-02", 57, "5:52"],
  ["Low End Theory Club", ["ezra", "kito"], 127, "5A", "2024-11-08", 61, "6:01", { explicit: true }],
  ["Calle Caliente", ["kito"], 126, "9A", "2023-07-14", 68, "5:44"],
  ["Bongo Fever", ["kito"], 125, "10A", "2021-08-06", 56, "6:10"],
  ["Shake the Room", ["kito"], 128, "11A", "2025-03-21", 70, "3:12", { explicit: true }],
  ["Groove Mechanic", ["kito"], 127, "12A", "2022-02-25", 52, "6:16", { missing: ["reccobeats"] }],
  // Nu disco / indie dance
  ["Neon Hearts", ["velvet"], 118, "9B", "2020-06-26", 49, "5:37"],
  ["Satellite Kiss", ["velvet"], 117, "7B", "2021-09-24", 45, "5:50"],
  ["Roller Rink Romance", ["velvet"], 116, "11B", "2019-07-19", 40, "6:04"],
  ["Mirrorball Theory", ["velvet"], 128, "8B", "2025-07-04", 44, "5:29", { missing: ESSENTIA_ONLY, clip: "disco-house-128-c" }],
  ["Cassette Heart", ["velvet"], 119, "1B", "2023-10-27", 42, "5:41", { missing: ["reccobeats", "soundnet"] }],
  // UK garage / speed garage / bassline
  ["Southside Rewind", ["dex"], 132, "7A", "2024-05-17", 58, "5:12", { missing: ESSENTIA_ONLY, clip: "ukg-shuffle-132-dm" }],
  ["Two Step Romance (feat. Kayla Strand)", ["dex", "kayla"], 131, "8A", "2023-03-31", 63, "4:48"],
  ["Pirate Radio Sunday", ["dex"], 130, "5A", "2021-05-07", 51, "5:20"],
  ["Flip the Script", ["dex"], 133, "3A", "2025-01-24", 47, "4:56", { missing: ["reccobeats"] }],
  ["Bus Stop Heartbreak", ["shy"], 132, "10A", "2022-11-18", 44, "4:41", { missing: UNKNOWN_EVERYWHERE }],
  ["Pager", ["shy"], 130, "9A", "2020-02-14", 48, "5:03"],
  ["Lights on Lower Marsh", ["shy"], 133, "4A", "2023-09-08", 46, "5:15"],
  ["Text Me Back", ["shy", "rina"], 131, "12A", "2025-04-11", 50, "4:37", { missing: ["reccobeats"] }],
  ["Wobble Theory", ["tiller"], 134, "6A", "2021-12-03", 43, "5:26", { overrides: { getsongbpm: { bpm: 67 } } }],
  ["Speed Trap", ["tiller"], 135, "1A", "2022-08-19", 39, "5:31"],
  ["Dubplate Special", ["tiller"], 136, "7A", "2024-10-31", 30, "5:08", { missing: UNKNOWN_EVERYWHERE }],
  ["Bassbin Romance", ["mo"], 138, "2A", "2020-11-13", 35, "4:59"],
  ["Sheffield Shuffle", ["mo"], 136, "3A", "2023-01-20", 37, "5:11", { overrides: { soundnet: { bpm: 68 } } }],
  ["Say It Twice", ["kayla"], 131, "11A", "2022-06-03", 60, "3:34"],
  ["Butterflies - Dub Mix", ["kayla"], 130, "12A", "2021-03-12", 41, "5:44"],
  ["Overtime", ["kayla"], 132, "6B", "2024-08-16", 55, "3:28"],
  ["Quay Lights", ["quay"], 131, "7A", "2019-05-24", 26, "5:22", { missing: ["reccobeats", "soundnet"] }],
  ["Garage Gospel", ["quay"], 130, "8B", "2020-09-11", 28, "5:35"],
  ["Funky Bus Home", ["rina"], 130, "10A", "2021-10-01", 44, "5:01"],
  ["Rooftop in Peckham", ["rina"], 129, "5B", "2023-07-28", 47, "4:52"],
  // Afro house
  ["Umoya", ["amani"], 122, "8A", "2022-03-04", 57, "7:01", { overrides: { soundnet: { key: "9A" } } }],
  ["Sunset over Durban", ["amani"], 121, "11A", "2023-11-24", 53, "6:47"],
  ["Drums of the Valley", ["amani"], 123, "12A", "2021-07-09", 49, "6:55"],
  ["Ngiyabonga", ["zuri"], 120, "4A", "2020-12-11", 45, "7:12"],
  ["Midnight Savanna", ["zuri"], 122, "5A", "2022-08-26", 50, "6:38"],
  ["Indlela (feat. Nala Dube)", ["zuri", "nala"], 121, "6A", "2024-04-19", 48, "6:50"],
  ["Zimbali", ["zuri"], 123, "7A", "2025-06-13", 42, "6:29", { missing: ["reccobeats"] }],
  ["Lagos Heat", ["lagos"], 124, "9A", "2023-05-19", 60, "6:18", { overrides: { reccobeats: { bpm: 123 }, getsongbpm: { key: "10A" } } }],
  ["Danfo Groove", ["lagos"], 123, "10A", "2022-01-28", 52, "6:24", { album: "Danfo Groove", albumType: "album" }],
  ["Ikoyi Nights", ["lagos"], 124, "11A", "2022-01-28", 47, "6:33", { album: "Danfo Groove", albumType: "album", missing: ESSENTIA_ONLY, clip: "afro-house-124-fsm" }],
  ["Okada Ride", ["lagos"], 124, "8A", "2022-01-28", 45, "6:02", { album: "Danfo Groove", albumType: "album" }],
  ["Gold Coast Ritual", ["kofi"], 120, "1A", "2021-04-30", 38, "7:20"],
  ["Harmattan", ["kofi"], 119, "2A", "2023-12-15", 36, "7:05", { missing: ["reccobeats", "soundnet"] }],
  ["Ashanti Gold", ["kofi"], 121, "10A", "2024-07-26", 40, "6:44"],
  ["Ancestors Dance", ["sibu"], 124, "7A", "2022-05-27", 51, "6:36"],
  ["Kwaito Memory", ["sibu"], 123, "8A", "2020-10-09", 44, "6:21"],
  ["Iron Drum", ["sibu"], 125, "3A", "2024-12-06", 47, "6:12"],
  ["Thandeka", ["nala"], 122, "11A", "2023-02-24", 43, "6:49"],
  ["River Song - Afro Mix", ["nala", "amani"], 121, "9A", "2025-08-22", 46, "6:57"],
  // Disco / disco house / french house
  ["Starlight Boogie", ["gloria"], 120, "7B", "2021-01-15", 58, "5:46", { overrides: { getsongbpm: { bpm: 240 } } }],
  ["Dance Floor Confession", ["gloria"], 122, "4B", "2022-07-22", 62, "5:58"],
  ["Velvet Rope", ["gloria"], 121, "9B", "2024-03-29", 55, "6:06"],
  ["Mirrorball Sermon", ["gloria", "hollis"], 123, "8B", "2025-10-17", 49, "6:11", { missing: ["reccobeats"] }],
  ["Lanterns in Kyoto", ["pagoda"], 115, "10B", "2019-08-30", 41, "6:35"],
  ["Pagoda Funk", ["pagoda"], 116, "8B", "2020-04-17", 44, "5:52"],
  ["Paper Moon Disco", ["pagoda"], 118, "6B", "2022-10-28", 46, "6:09"],
  ["Skate Night", ["roller"], 118, "5B", "2018-06-15", 35, "5:24"],
  ["Hustle on Fifth", ["roller"], 120, "3B", "2021-06-25", 39, "5:33"],
  ["Bassline Boulevard", ["roller"], 119, "2B", "2023-04-14", 37, "5:40"],
  ["Funk Express", ["roller"], 121, "6B", "2024-11-22", 34, "5:18", { missing: ["reccobeats", "soundnet"] }],
  ["Mirage", ["dolores"], 122, "11B", "2020-07-31", 45, "6:02"],
  ["Milano Midnight", ["dolores"], 123, "12B", "2022-03-18", 43, "6:14"],
  ["Discoteca", ["dolores"], 124, "1B", "2024-01-26", 48, "5:55"],
  ["Agua Dulce", ["paloma"], 117, "9B", "2021-08-20", 40, "6:23"],
  ["Ibiza Postcard", ["paloma"], 119, "10B", "2023-08-11", 42, "6:01"],
  ["Copacabana Static", ["paloma"], 120, "12B", "2025-02-28", 38, "5:49"],
  ["Rue de la Nuit", ["felix"], 124, "8B", "2019-03-22", 53, "5:36"],
  ["Filtre d'Amour", ["felix"], 125, "9B", "2021-10-29", 57, "5:41"],
  ["Le Weekend", ["felix"], 123, "7B", "2023-06-30", 51, "5:27"],
];

// ─── Build ───────────────────────────────────────────────────────────────────

function buildArtist(key: ArtistKey): MockArtist {
  const [name, genres, country, popularity, onLastFm] = ARTIST_ROWS[key] as ArtistRow;
  const [followers] = hashInts(`followers:${key}`, 1);
  return {
    id: spotifyId("artist", name),
    name,
    genres: [...genres],
    country,
    popularity,
    followers: 2_000 + (followers % 400_000),
    lastfmTags: onLastFm
      ? [...genres, ...(popularity > 50 ? ["seen live"] : []), "electronic", "dance"]
      : null,
  };
}

export const MOCK_ARTISTS: readonly MockArtist[] = (Object.keys(ARTIST_ROWS) as ArtistKey[]).map(
  buildArtist
);

const artistByKey = new Map(
  (Object.keys(ARTIST_ROWS) as ArtistKey[]).map((key, i) => [key, MOCK_ARTISTS[i]])
);

function durationMs(text: string): number {
  const [m, s] = text.split(":").map(Number);
  return (m * 60 + s) * 1000;
}

function nearestClip(bpm: number): MockAudioClip {
  let best: MockAudioClip = "deep-house-122-am";
  for (const [clip, info] of Object.entries(MOCK_AUDIO_CLIPS) as [MockAudioClip, { bpm: number }][]) {
    if (Math.abs(info.bpm - bpm) < Math.abs(MOCK_AUDIO_CLIPS[best].bpm - bpm)) best = clip;
  }
  return best;
}

const ISRC_COUNTRY: Record<string, string> = { US: "US", GB: "GB", ZA: "ZA", NG: "NG", GH: "GH" };

function buildTrack(row: TrackRow, index: number): MockTrack {
  const [title, artistKeys, bpm, key, released, popularity, duration, options = {}] = row;
  const artists = artistKeys.map((k) => artistByKey.get(k)!);
  const camelot = parseMusicalKeyString(key);
  if (!camelot) throw new Error(`Bad Camelot key ${key} for ${title}`);

  const identity = `${title}|${artists.map((a) => a.name).join(",")}`;
  const [h0, h1, h2, h3, h4] = hashInts(identity, 5);
  const albumName = options.album ?? baseTitle(title);
  const missing = new Set(options.missing ?? []);
  const genres = [...new Set(artists.flatMap((a) => a.genres))];
  const country = ISRC_COUNTRY[artists[0].country] ?? "GB";
  const energyBase = 0.45 + (bpm - 115) * 0.02;

  return {
    id: spotifyId("track", identity),
    title,
    artists,
    album: {
      id: spotifyId("album", `${albumName}|${artists[0].name}`),
      name: albumName,
      type: options.albumType ?? "single",
      releaseDate: released,
    },
    bpm,
    camelot,
    popularity,
    durationMs: durationMs(duration),
    explicit: options.explicit ?? false,
    isrc: `${country}MK${"ABCDEFGHJK"[h0 % 10]}${released.slice(2, 4)}${String(h1 % 100000).padStart(5, "0")}`,
    mbid: uuidFrom(`mbid:${identity}`),
    deezerId: 100_000_000 + (h2 % 900_000_000),
    itunesId: 1_000_000_000 + (h3 % 900_000_000),
    energy: Math.round(Math.min(0.95, Math.max(0.3, energyBase + ((h4 % 100) - 50) / 500)) * 1000) / 1000,
    danceability: Math.round((0.6 + (h4 % 300) / 1000) * 1000) / 1000,
    valence: Math.round((0.25 + (h2 % 600) / 1000) * 1000) / 1000,
    genres,
    clip: options.clip ?? nearestClip(bpm),
    missing,
    seedCached: missing.size === 0 && index % 3 !== 2,
    overrides: options.overrides ?? {},
  };
}

export const MOCK_TRACKS: readonly MockTrack[] = TRACK_ROWS.map(buildTrack);

const byId = new Map(MOCK_TRACKS.map((t) => [t.id, t]));
const byIsrc = new Map(MOCK_TRACKS.map((t) => [t.isrc, t]));

export function findTrackById(id: string): MockTrack | undefined {
  return byId.get(id);
}

export function findTrackByIsrc(isrc: string): MockTrack | undefined {
  return byIsrc.get(isrc.trim().toUpperCase());
}

export function findTrackByAlbumId(albumId: string): MockTrack | undefined {
  return MOCK_TRACKS.find((t) => t.album.id === albumId);
}

export function findArtistById(id: string): MockArtist | undefined {
  return MOCK_ARTISTS.find((a) => a.id === id);
}

export function findArtistByName(name: string): MockArtist | undefined {
  const wanted = normalizeText(name);
  return MOCK_ARTISTS.find((a) => normalizeText(a.name) === wanted);
}

export function artistLine(track: MockTrack): string {
  return track.artists.map((a) => a.name).join(", ");
}

/** What a given provider reports for a track (with overrides), or null when it doesn't know it. */
export function providerView(track: MockTrack, provider: MockProviderName): ProviderReading | null {
  if (track.missing.has(provider)) return null;
  const override = track.overrides[provider];
  const camelot = (override?.key && parseMusicalKeyString(override.key)) || track.camelot;
  return { bpm: override?.bpm ?? track.bpm, camelot };
}

// ─── Matching / search ───────────────────────────────────────────────────────

function words(value: string): string[] {
  return normalizeText(value).split(" ").filter(Boolean);
}

/** Title + primary-artist lookup used by the title/artist-keyed providers. */
export function matchTrack(
  title: string,
  artist: string,
  provider?: MockProviderName
): MockTrack | undefined {
  const wantTitle = normalizeText(baseTitle(title));
  const wantArtist = normalizeText(artist);
  if (!wantTitle) return undefined;

  return MOCK_TRACKS.find((track) => {
    if (provider && track.missing.has(provider)) return false;
    if (normalizeText(baseTitle(track.title)) !== wantTitle) return false;
    if (!wantArtist) return true;
    return track.artists.some((a) => {
      const name = normalizeText(a.name);
      return name === wantArtist || name.includes(wantArtist) || wantArtist.includes(name);
    });
  });
}

function trigrams(value: string): Set<string> {
  const padded = `  ${value} `;
  const grams = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) grams.add(padded.slice(i, i + 3));
  return grams;
}

function trigramSimilarity(a: string, b: string): number {
  const ga = trigrams(a);
  const gb = trigrams(b);
  let shared = 0;
  for (const g of ga) if (gb.has(g)) shared++;
  return shared / (ga.size + gb.size - shared || 1);
}

interface FieldQuery {
  text: string[];
  track?: string;
  artist?: string;
  album?: string;
  isrc?: string;
}

/** Splits Spotify-style field filters (`track:… artist:… isrc:…`) from free text. */
function parseQuery(query: string): FieldQuery {
  const parsed: FieldQuery = { text: [] };
  const pattern = /(track|artist|album|isrc):("[^"]*"|.*?)(?=\s+(?:track|artist|album|isrc|year|genre):|$)/gi;
  let rest = query;
  for (const match of query.matchAll(pattern)) {
    const field = match[1].toLowerCase() as "track" | "artist" | "album" | "isrc";
    parsed[field] = match[2].replace(/^"|"$/g, "").trim();
    rest = rest.replace(match[0], " ");
  }
  parsed.text = words(rest.replace(/(year|genre):\S+/gi, " "));
  return parsed;
}

function scoreTrack(track: MockTrack, tokens: string[]): { matched: number; score: number } {
  const title = words(track.title);
  const artist = track.artists.flatMap((a) => words(a.name));
  const extra = [...words(track.album.name), ...track.genres.flatMap(words)];
  let matched = 0;
  let score = 0;
  for (const token of tokens) {
    const hit = (list: string[], full: number, prefix: number) =>
      list.includes(token) ? full : list.some((w) => w.startsWith(token)) ? prefix : 0;
    const best = Math.max(hit(title, 3, 2), hit(artist, 2.5, 1.5), hit(extra, 1, 0.5));
    if (best > 0) matched++;
    score += best;
  }
  return { matched, score };
}

/**
 * Fuzzy catalog search shaped after Spotify's behaviour: field filters narrow,
 * free-text tokens must all match (prefixes allowed for typeahead), falling back
 * to partial and then trigram (typo-tolerant) matches.
 */
export function searchTracks(
  query: string,
  options: { limit?: number; provider?: MockProviderName } = {}
): MockTrack[] {
  const limit = options.limit ?? 8;
  const parsed = parseQuery(query);
  let pool = MOCK_TRACKS.filter((t) => !options.provider || !t.missing.has(options.provider));

  if (parsed.isrc) pool = pool.filter((t) => t.isrc === parsed.isrc!.toUpperCase());
  if (parsed.track) {
    const want = normalizeText(baseTitle(parsed.track));
    pool = pool.filter((t) => normalizeText(baseTitle(t.title)).includes(want));
  }
  if (parsed.artist) {
    const want = normalizeText(parsed.artist);
    pool = pool.filter((t) => t.artists.some((a) => normalizeText(a.name).includes(want)));
  }
  if (parsed.album) {
    const want = normalizeText(parsed.album);
    pool = pool.filter((t) => normalizeText(t.album.name).includes(want));
  }

  const tokens = parsed.text;
  if (tokens.length === 0) {
    return [...pool].sort((a, b) => b.popularity - a.popularity).slice(0, limit);
  }

  const scored = pool.map((track) => ({ track, ...scoreTrack(track, tokens) }));
  const byScore = (a: { score: number; track: MockTrack }, b: { score: number; track: MockTrack }) =>
    b.score - a.score || b.track.popularity - a.track.popularity;

  const full = scored.filter((s) => s.matched === tokens.length).sort(byScore);
  if (full.length > 0) return full.slice(0, limit).map((s) => s.track);

  const partial = scored.filter((s) => s.matched >= Math.ceil(tokens.length / 2)).sort(byScore);
  if (partial.length > 0) return partial.slice(0, limit).map((s) => s.track);

  const phrase = tokens.join(" ");
  return pool
    .map((track) => ({
      track,
      score: Math.max(
        trigramSimilarity(phrase, normalizeText(track.title)),
        trigramSimilarity(phrase, normalizeText(artistLine(track)))
      ),
    }))
    .filter((s) => s.score >= 0.3)
    .sort(byScore)
    .slice(0, limit)
    .map((s) => s.track);
}
