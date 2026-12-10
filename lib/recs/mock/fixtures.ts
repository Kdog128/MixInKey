/**
 * Mock-mode catalog for the recommendation engine (`MOCK_APIS=1` and tests).
 *
 * The two seeds are the real-world pair that returned "No suggestions found"
 * in production: a Defected DJ-mix segment (mashup, "- Mixed") and John
 * Summit's April 2026 single, which Last.fm has no similar-track data for.
 * Titles and credits match Spotify (the Witch Doctor remix is credited to
 * John Summit, Nic Fanciulli and Hot Since 82; "U Won't C Me" to Mystic Bill
 * is assumed). Their BPM/key values and every candidate below are invented
 * fixtures, not facts about real recordings: live, DON'T BELIEVE IT is 128 BPM
 * in 4B (SoundNet, 2026-12-09).
 *
 * Candidates deliberately include failures the engine must filter out: a
 * clashing key, an unmixable BPM, no BPM/key anywhere, and a song Spotify
 * doesn't have.
 */

export interface FixtureTrack {
  id: string;
  name: string;
  artists: string[];
  album: string;
  release_date: string;
  /** null = no provider knows the BPM/key. */
  bpm: number | null;
  camelot: string | null;
  genres: string[];
  /** In `tracks_cache` (the cache pool); otherwise found via external lookup. */
  cached: boolean;
  /** Artwork gradient hue. */
  hue: number;
  /** Audio-feature energy, 0–1 (the mocked `energies`); unknown when missing. */
  energy?: number;
  /** In the mocked new-releases feed, dated 3 days before "now". */
  fresh?: boolean;
}

export const TRACK_1_ID = "mock-witch-doctor-mixed";
export const TRACK_2_ID = "mock-dont-believe-it";

/** Track 1 of the failing production pair — a DJ-mix segment and mashup. */
export const TRACK_1: FixtureTrack = {
  id: TRACK_1_ID,
  name: "Witch Doctor (Hot Since 82 Remix) / U Won’t C Me (Accapella) - Mixed",
  artists: ["John Summit", "Nic Fanciulli", "Mystic Bill", "Hot Since 82"],
  album: "Defected In The House Ibiza 2026 (DJ Mix)",
  release_date: "2026-06-19",
  bpm: 126,
  camelot: "9A",
  genres: [],
  cached: false,
  hue: 18,
};

/** Track 2 of the failing production pair — a new release with no Last.fm history. */
export const TRACK_2: FixtureTrack = {
  id: TRACK_2_ID,
  name: "DON’T BELIEVE IT",
  artists: ["John Summit", "Absolutely"],
  album: "DON’T BELIEVE IT",
  release_date: "2026-04-10",
  bpm: 126,
  camelot: "8A",
  genres: ["tech house", "house"],
  cached: true,
  hue: 268,
  energy: 0.78,
};

function track(
  slug: string,
  name: string,
  artists: string[],
  bpm: number | null,
  camelot: string | null,
  extra: Partial<FixtureTrack> = {}
): FixtureTrack {
  return {
    id: `mock-${slug}`,
    name,
    artists,
    album: name,
    release_date: "2025-09-12",
    bpm,
    camelot,
    genres: ["tech house"],
    cached: false,
    hue: (slug.length * 47) % 360,
    ...extra,
  };
}

export const FIXTURE_TRACKS: FixtureTrack[] = [
  TRACK_1,
  TRACK_2,
  // A brand-new promo nothing knows yet: the "explain the empty state" scene.
  track("afterglow-protocol", "Afterglow Protocol", ["Sable Unit"], 124, "12B", { release_date: "2023-03-03", hue: 300 }),
  track("first-light-dubplate", "First Light (Dubplate Mix)", ["Sable Unit"], 124, "12B", {
    release_date: "2026-11-20",
    hue: 190,
  }),
  // Originals inside the Track 1 mashup.
  // In the cache, like production: the remix inside Track 1 must never come back as a pick.
  track("witch-doctor-hs82", "Witch Doctor (Hot Since 82 Remix)", ["John Summit", "Nic Fanciulli", "Hot Since 82"], 125, "9A", {
    release_date: "2024-05-03",
    cached: true,
  }),
  track("u-wont-c-me", "U Won't C Me", ["Mystic Bill"], 124, "9A", { release_date: "1999-01-01", genres: ["house"] }),
  // Top tracks of artists Last.fm calls similar to John Summit.
  track("static-bloom", "Static Bloom", ["Kilo Harbor"], 126, "9A", { hue: 200, energy: 0.84 }),
  track("late-checkout", "Late Checkout", ["Kilo Harbor"], 127, "8A", { cached: true, hue: 330, energy: 0.74 }),
  track("northline", "Northline", ["Kilo Harbor"], null, null),
  track("glass-hours", "Glass Hours", ["Mara Vey"], 125, "3B"),
  track("fever-logic", "Fever Logic", ["Mara Vey", "Duskline"], 126, "8B", { hue: 150, energy: 0.8 }),
  track("hold-the-floor", "Hold The Floor", ["Duskline"], 124, "7A", { hue: 45, energy: 0.62 }),
  track("basement-weather", "Basement Weather", ["Duskline"], 100, "8A"),
  // Spotify only has a radio-stream upload of this one; Beatport has the real release.
  track("pressure-point", "PRESSURE POINT (Radio 1 Rip)", ["Oto Ferro"], 128, "9B", { hue: 95, energy: 0.9 }),
  track("second-wind", "Second Wind", ["Low Tide Club"], 126, "10A", { hue: 5, energy: 0.75 }),
  // Production regression (2026-12-09): cache rows that mix by key but are wrong picks.
  track("radiohead-right-place", "Everything In Its Right Place", ["Radiohead"], 126, "8A", {
    cached: true,
    genres: ["alternative rock", "electronic", "art rock"],
    hue: 10,
  }),
  track("lost-frequencies-stream", "Reality (Armada Stream) [ANR039]", ["Lost Frequencies"], 125, "8B", {
    cached: true,
    genres: ["deep house", "tropical house"],
    album: "A State Of Trance Episode 1200",
  }),
  track("untagged-tool", "Untitled Tool", ["Unknown Producer"], 126, "8A", { cached: true, genres: [] }),
  track("sin-retorno", "Sin Retorno", ["Rey De Reyes"], 126, "8A", { genres: ["latin", "reggaeton"] }),
  // Cache-only tracks (the "Your cache" pool).
  track("concrete-bloom", "Concrete Bloom", ["Mara Vey"], 125, "8A", { cached: true, hue: 280, energy: 0.66 }),
  // The label & remixer graph: a John Summit remix, and a label mate on DON'T BELIEVE IT's label.
  track("inside-out-js-remix", "Inside Out (John Summit Remix)", ["Mara Vey", "John Summit"], 126, "8A", { hue: 310, energy: 0.8 }),
  track("night-drive", "Night Drive", ["Oto Ferro"], 125, "9A", { hue: 190, energy: 0.76 }),
  // New this week: the mocked new-releases feed dates it 3 days before "now".
  track("first-light", "First Light", ["Nova Rae"], 126, "8A", { hue: 40, energy: 0.79, fresh: true, genres: ["tech house"] }),
  track("paper-satellites", "Paper Satellites", ["Duskline"], 124, "9B", {
    cached: true,
    genres: ["deep house"],
  }),
  track("night-bus-theory", "Night Bus Theory", ["Oto Ferro"], 128, "3A", { cached: true }),
  track("warehouse-prayer", "Warehouse Prayer", ["Low Tide Club"], 127, "7A", {
    cached: true,
    genres: ["house"],
    hue: 220,
  }),
];

/** Last.fm artist.getSimilar, keyed by folded artist name. */
export const SIMILAR_ARTISTS: Record<string, Array<{ name: string; match: number }>> = {
  "john summit": [
    { name: "Kilo Harbor", match: 0.92 },
    { name: "Mara Vey", match: 0.85 },
    { name: "Duskline", match: 0.8 },
    { name: "Oto Ferro", match: 0.74 },
    { name: "Jaya Ren", match: 0.66 },
    { name: "Low Tide Club", match: 0.6 },
    { name: "Nova Rae", match: 0.55 },
  ],
};

/** Last.fm artist.getTopTracks, keyed by folded artist name. "Undertow" isn't on Spotify. */
export const TOP_TRACKS: Record<string, string[]> = {
  "kilo harbor": ["Static Bloom", "Late Checkout", "Northline"],
  "mara vey": ["Glass Hours", "Fever Logic"],
  duskline: ["Hold The Floor", "Basement Weather"],
  "oto ferro": ["Pressure Point"],
  "jaya ren": ["Undertow"],
  "low tide club": ["Second Wind"],
};

/**
 * Last.fm track.getSimilar, keyed by `trackKey`. Neither seed has entries:
 * that's the production failure. The Witch Doctor original does, so a mashup
 * seed recovers through its originals.
 */
export const SIMILAR_TRACKS: Record<string, Array<{ name: string; artist: string; match: number }>> = {
  "witch doctor::john summit": [
    { name: "Hold The Floor", artist: "Duskline", match: 0.81 },
    { name: "Pressure Point", artist: "Oto Ferro", match: 0.64 },
  ],
};

export function fixtureArtwork(hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 70% 55%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360} 65% 25%)"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="32" r="11" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Last.fm artist tags, keyed by folded artist name. */
export const ARTIST_GENRES: Record<string, string[]> = {
  "john summit": ["tech house", "house"],
};

type PlaylistFixture = { id: string; name: string; tracks: Array<[title: string, artist: string]> };

/**
 * User-made public playlists (Deezer-shaped) around Track 2. Titles are
 * spelled the way real playlists spell them — curly quotes, version suffixes —
 * so seed matching goes through normalization.
 */
export const PUBLIC_PLAYLISTS: PlaylistFixture[] = [
  // Junk co-occurrence, like production's random public playlists: wrong genres,
  // a stream upload, and the remix inside Track 1, all right after the seed.
  {
    id: "mock-pl-gym-mix",
    name: "Gym Motivation 2026",
    tracks: [
      ["DON'T BELIEVE IT", "John Summit"],
      ["Sin Retorno", "Rey De Reyes"],
      ["Everything In Its Right Place", "Radiohead"],
      ["Reality (Armada Stream) [ANR039]", "Lost Frequencies"],
      ["Witch Doctor (Hot Since 82 Remix)", "John Summit, Nic Fanciulli, Hot Since 82"],
    ],
  },
  {
    id: "mock-pl-late-drive",
    name: "late night drive",
    tracks: [
      ["DON'T BELIEVE IT", "John Summit, Absolutely"],
      ["Everything In Its Right Place", "Radiohead"],
      ["Sin Retorno", "Rey De Reyes"],
      ["Witch Doctor (Hot Since 82 Remix)", "John Summit, Nic Fanciulli, Hot Since 82"],
      ["Reality (Armada Stream) [ANR039]", "Lost Frequencies"],
    ],
  },
  {
    id: "mock-pl-tech-house-weekly",
    name: "Tech House Weekly",
    tracks: [
      ["Concrete Bloom", "Mara Vey"],
      ["Late Checkout", "Kilo Harbor"],
      ["DON'T BELIEVE IT", "John Summit"],
      ["Pressure Point", "Oto Ferro"],
      ["Fever Logic", "Mara Vey"],
      ["Glass Hours", "Mara Vey"],
      ["Warehouse Prayer", "Low Tide Club"],
    ],
  },
  {
    id: "mock-pl-ibiza-warmup",
    name: "Ibiza 2026 warm-up",
    tracks: [
      ["Static Bloom", "Kilo Harbor"],
      ["Hold The Floor", "Duskline"],
      ["Don't Believe It (Extended Mix)", "John Summit, Absolutely"],
      ["Pressure Point", "Oto Ferro"],
      ["Night Bus Theory", "Oto Ferro"],
      ["Second Wind", "Low Tide Club"],
    ],
  },
  {
    id: "mock-pl-peak-time",
    name: "Peak time house",
    tracks: [
      ["Basement Weather", "Duskline"],
      ["DON’T BELIEVE IT", "John Summit"],
      ["Glass Hours", "Mara Vey"],
      ["Pressure Point", "Oto Ferro"],
      ["Fever Logic", "Mara Vey"],
    ],
  },
];

/** The signed-in DJ's own Spotify playlist (mock mode treats any user token as connected). */
export const OWN_PLAYLISTS: Array<{ id: string; name: string; trackIds: string[] }> = [
  {
    id: "mock-own-closing-sets",
    name: "Closing sets",
    trackIds: [TRACK_2_ID, "mock-warehouse-prayer", "mock-second-wind"],
  },
];

type SetLine = [title: string, artist: string];
const set = (url: string, title: string, dj: string, date: string, notability: number, tracks: SetLine[]) => ({
  url: `https://tracklists.example/${url}`,
  title,
  dj,
  date,
  notability,
  origin: "research" as const,
  tracks: tracks.map(([title, artist]) => ({ title, artist })),
});

/**
 * DJ-set tracklists containing Track 2 (fictional sets and DJs). Static Bloom
 * follows it in three of them, so it should lead "Played in sets".
 */
export const DJ_SETS = [
  set("defected-ibiza-2026", "Defected Ibiza 2026", "Marta Spins", "2026-10-04", 1, [
    ["Concrete Bloom", "Mara Vey"],
    ["Pressure Point", "Oto Ferro"],
    ["DON'T BELIEVE IT", "John Summit & Absolutely"],
    ["Static Bloom", "Kilo Harbor"],
    ["Fever Logic", "Mara Vey"],
    ["Hold The Floor", "Duskline"],
  ]),
  set("warehouse-opening-2026", "Warehouse Project Opening Night", "Kofi Lane", "2026-09-20", 0.8, [
    ["Hold The Floor", "Duskline"],
    ["Don't Believe It (Extended Mix)", "John Summit, Absolutely"],
    ["Static Bloom (Extended Mix)", "Kilo Harbor"],
    ["Second Wind", "Low Tide Club"],
  ]),
  set("kilo-harbor-b2b-duskline", "Kilo Harbor b2b Duskline", "Kilo Harbor", "2026-07-12", 0.6, [
    ["Late Checkout", "Kilo Harbor"],
    ["DON’T BELIEVE IT", "John Summit"],
    ["Static Bloom", "Kilo Harbor"],
    ["Glass Hours", "Mara Vey"],
  ]),
  set("leo-b-studio-mix", "Studio mix", "Leo B", "2026-05-02", 0.3, [
    ["Glass Hours", "Mara Vey"],
    ["DON'T BELIEVE IT", "John Summit"],
    ["Basement Weather", "Duskline"],
    ["Concrete Bloom", "Mara Vey"],
  ]),
];

/**
 * Beatport charts (fictional curators): two with Track 2 (a DJ chart and a
 * genre chart) and one with the Witch Doctor remix inside Track 1.
 */
export const BEATPORT_CHARTS = [
  {
    url: "https://beatport.example/chart/duskline-ibiza-tools",
    name: "Ibiza Tools",
    curator: "Duskline",
    genre: "Tech House",
    date: "2026-06-30",
    tracks: [
      { title: "Witch Doctor (Hot Since 82 Remix)", artist: "John Summit, Nic Fanciulli, Hot Since 82", mix: "Hot Since 82 Remix" },
      { title: "Static Bloom", artist: "Kilo Harbor", mix: "Extended Mix" },
      { title: "Pressure Point", artist: "Oto Ferro", mix: "Extended Mix" },
      { title: "Hold The Floor", artist: "Duskline", mix: "Extended Mix" },
    ],
  },
  {
    url: "https://beatport.example/chart/mara-vey-april-picks",
    name: "April Picks",
    curator: "Mara Vey",
    genre: "Tech House",
    date: "2026-04-28",
    tracks: [
      { title: "DON'T BELIEVE IT", artist: "John Summit, Absolutely", mix: "Extended Mix" },
      { title: "Late Checkout", artist: "Kilo Harbor", mix: "Original Mix" },
      { title: "Second Wind", artist: "Low Tide Club", mix: "Extended Mix" },
      { title: "Night Bus Theory", artist: "Oto Ferro", mix: "Original Mix" },
    ],
  },
  {
    url: "https://beatport.example/genre/tech-house/top-100",
    name: "Tech House Top 100",
    curator: null,
    genre: "Tech House",
    date: "2026-12-01",
    tracks: [
      { title: "Concrete Bloom", artist: "Mara Vey", mix: "Original Mix" },
      { title: "DON'T BELIEVE IT", artist: "John Summit, Absolutely", mix: "Extended Mix" },
      { title: "Pressure Point", artist: "Oto Ferro", mix: "Extended Mix" },
    ],
  },
];

const release = (slug: string, title: string, mix: string, artists: string[], label: string, bpm: number, key: string) => ({
  url: `https://beatport.example/track/${slug}`,
  title,
  mix,
  artists,
  label,
  bpm,
  key,
  release_date: "2026-03-13",
});

/** Canonical releases (fictional labels). Pressure Point fixes the radio-rip title. */
export const BEATPORT_RELEASES = [
  release("dont-believe-it", "DON'T BELIEVE IT", "Extended Mix", ["John Summit", "Absolutely"], "Fixture Records", 126, "A Minor"),
  release("static-bloom", "Static Bloom", "Extended Mix", ["Kilo Harbor"], "Harbor Sound", 126, "E Minor"),
  release("late-checkout", "Late Checkout", "Original Mix", ["Kilo Harbor"], "Harbor Sound", 127, "A Minor"),
  release("pressure-point", "Pressure Point", "Extended Mix", ["Oto Ferro"], "Ferro Tone", 128, "G Major"),
  release("hold-the-floor", "Hold The Floor", "Extended Mix", ["Duskline"], "Dusk Audio", 124, "D Minor"),
  release("night-drive", "Night Drive", "Original Mix", ["Oto Ferro"], "Fixture Records", 125, "E Minor"),
];
