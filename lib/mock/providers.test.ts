import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as artworkRoute } from "@/app/api/mock/artwork/[id]/route";
import { GET as audioRoute } from "@/app/api/mock/audio/[clip]/route";
import { GET as searchRoute } from "@/app/api/spotify/search/route";
import { findDeezerPreview, fetchDeezerPreviewAudio } from "@/lib/deezer";
import { fetchGetSongBpmData } from "@/lib/getsongbpm";
import { fetchLastFmArtistGenres, fetchLastFmSimilarArtists, fetchLastFmSimilarTracks } from "@/lib/lastfm";
import { fetchLastfmTopArtists } from "@/lib/lastfm-user";
import { MOCK_TRACKS, artistLine, providerView, type MockTrack } from "@/lib/mock/catalog";
import { installMockMode } from "@/lib/mock/install";
import { fetchTrackAudioAnalysis } from "@/lib/musicbrainz";
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { fetchSoundNetAnalysis } from "@/lib/soundnet";

const track = (title: string): MockTrack => MOCK_TRACKS.find((t) => t.title === title)!;
const input = (t: MockTrack) => ({ title: t.title, artist: artistLine(t), duration_ms: t.durationMs });

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  // Anything that slips past the interceptor fails loudly instead of using the network.
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => vi.stubEnv("MOCK_FAIL", ""));

describe("Spotify + iTunes", () => {
  it("search route maps Spotify-shaped results with mock artwork", async () => {
    const res = await searchRoute(new NextRequest("http://localhost/api/spotify/search?q=low%20tide"));
    const { tracks } = await res.json();
    expect(res.headers.get("x-source")).toBeNull();
    expect(tracks[0]).toMatchObject({
      name: "Low Tide Signals",
      artist: "Marlowe Vance",
      isrc: track("Low Tide Signals").isrc,
      image: expect.stringMatching(/^\/api\/mock\/artwork\/\w+\.svg\?size=300$/),
    });
  });

  it("falls back to iTunes when Spotify is forced to 429", async () => {
    vi.stubEnv("MOCK_FAIL", "spotify");
    const res = await searchRoute(new NextRequest("http://localhost/api/spotify/search?q=umoya"));
    const { tracks } = await res.json();
    expect(res.headers.get("x-source")).toBe("itunes");
    expect(tracks[0]).toMatchObject({ name: "Umoya", spotify_id: null, id: String(track("Umoya").itunesId) });
    expect(tracks[0].image).toContain("640x640bb");
  });

  it("refuses /me endpoints for app tokens", async () => {
    const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { Authorization: "Basic eDp5" },
      body: "grant_type=client_credentials",
    });
    const { access_token } = await tokenRes.json();
    const me = await fetch("https://api.spotify.com/v1/me/player/recently-played", {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    expect(me.status).toBe(401);
  });
});

describe("BPM/key providers agree with the catalog, including deliberate disagreements", () => {
  it("ReccoBeats returns features for known ids and omits unknown ones", async () => {
    const known = track("Lagos Heat");
    const unknown = track("Body Language - Club Mix");
    const result = await fetchReccoBeatsBySpotifyIds([known.id, unknown.id]);
    expect(result.get(known.id)?.analysis).toMatchObject({ bpm: 123, camelot: { label: "9A" }, source: "reccobeats" });
    expect(result.get(known.id)?.popularity).toBe(known.popularity);
    expect(result.get(unknown.id)?.analysis).toBeNull();
  });

  it("ReccoBeats splits more than 40 ids into batches the API accepts", async () => {
    const ids = MOCK_TRACKS.filter((t) => !t.missing.has("reccobeats")).slice(0, 45).map((t) => t.id);
    expect(ids).toHaveLength(45);
    const result = await fetchReccoBeatsBySpotifyIds(ids);
    expect(result.size).toBe(45);
    for (const id of ids) expect(result.get(id)?.popularity).toBe(MOCK_TRACKS.find((t) => t.id === id)!.popularity);
  });

  it("GetSongBPM parses ♯ keys and half-time tempos", async () => {
    const sharp = await fetchGetSongBpmData(input(track("Moss & Marble")));
    expect(sharp.analysis).toMatchObject({ bpm: 119, camelot: { label: "11A" } });
    const half = await fetchGetSongBpmData(input(track("Wobble Theory")));
    expect(half.analysis.bpm).toBe(67);
    expect(half.genres.length).toBeGreaterThan(0);
  });

  it("SoundNet reports its own key for an overridden track", async () => {
    const t = track("Hold the Light - Extended Mix");
    const analysis = await fetchSoundNetAnalysis(t.id);
    expect(analysis.camelot?.label).toBe(providerView(t, "soundnet")!.camelot.label);
    expect(analysis.camelot?.label).not.toBe(t.camelot.label);
  });

  it("MusicBrainz finds the recording (an MBID, no BPM/key)", async () => {
    const t = track("Salt on the Window");
    const analysis = await fetchTrackAudioAnalysis({ artist: artistLine(t), title: t.title, duration_ms: t.durationMs });
    expect(analysis).toMatchObject({ mbid: t.mbid, bpm: null, musicalKey: null });
  });
});

describe("Last.fm + Deezer", () => {
  it("artist tags become genres; unknown artists return none", async () => {
    expect(await fetchLastFmArtistGenres("Amani Sol")).toEqual(["afro house", "deep afro house", "electronic"]);
    expect(await fetchLastFmArtistGenres("South Quay Sound")).toEqual([]);
  });

  it("track.getsimilar returns same-genre catalog tracks", async () => {
    const similar = await fetchLastFmSimilarTracks("Umoya", "Amani Sol", 5);
    expect(similar).toHaveLength(5);
    expect(similar.map((s) => s.name)).not.toContain("Umoya");
  });

  it("artist.getsimilar lists catalog artists sharing a genre, closest first; unknown artists have none", async () => {
    const similar = await fetchLastFmSimilarArtists("Dex Carrow", 5);
    expect(similar.map((s) => s.name)).toEqual(["Shy Margate", "Kayla Strand", "Rina Okoro", "Mo Bassington"]);
    expect(similar[0].match).toBe(1);
    expect(similar.every((s, i) => i === 0 || s.match! <= similar[i - 1].match!)).toBe(true);
    expect(await fetchLastFmSimilarArtists("Nova Reyes")).toEqual([]);
  });

  it("user.gettopartists charts catalog artists per user and period; 'nobody' users don't exist", async () => {
    const year = await fetchLastfmTopArtists("djkyn", "12month");
    const again = await fetchLastfmTopArtists("djkyn", "12month");
    const week = await fetchLastfmTopArtists("djkyn", "7day");
    expect(year.ok && year.artists).toHaveLength(12);
    expect(again).toEqual(year);
    expect(week.ok && week.artists.map((a) => a.name)).not.toEqual(year.ok && year.artists.map((a) => a.name));
    expect(year.ok && year.artists.slice(0, 8).some((a) => a.genres.length > 0)).toBe(true);
    expect(year.ok && year.artists[0].playcount).toBeGreaterThan(year.ok ? year.artists[11].playcount : 0);
    expect(await fetchLastfmTopArtists("nobody-here", "overall")).toMatchObject({ ok: false, error: "not_found" });
  });

  it("Deezer resolves a preview whose CDN link streams synthesized WAV", async () => {
    const t = track("Salt on the Window");
    const match = await findDeezerPreview({ title: t.title, artist: artistLine(t), isrc: t.isrc, duration_ms: t.durationMs });
    expect(match?.preview).toMatch(/^https:\/\/cdnt-preview\.dzcdn\.net\/api\/1\/1\//);
    const audio = await fetchDeezerPreviewAudio(match!.preview);
    expect(new TextDecoder().decode(new Uint8Array(audio!).slice(0, 4))).toBe("RIFF");
    // Synthesizing the clip is CPU-bound: give it room under coverage while other suites run.
  }, 20_000);
});

describe("interceptor", () => {
  it("blocks hosts without a provider", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(fetch("https://example.com/")).rejects.toThrow("fetch failed");
    expect(error).toHaveBeenCalledWith(expect.stringContaining("example.com"));
  });

  it("survives fetch being reassigned (next dev restores its startup fetch on hot reload)", async () => {
    const before = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("real network used after reset"));
    try {
      const res = await fetch("https://api.reccobeats.com/v1/track?ids=" + track("Umoya").id);
      expect((await res.json()).content).toHaveLength(1);
    } finally {
      globalThis.fetch = before;
    }
  });

  it("forced timeouts honour the caller's AbortSignal", async () => {
    vi.stubEnv("MOCK_FAIL", "reccobeats:timeout");
    await expect(
      fetch("https://api.reccobeats.com/v1/track?ids=x", { signal: AbortSignal.timeout(50) })
    ).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("forced HTTP failures use the provider's error format", async () => {
    vi.stubEnv("MOCK_FAIL", "lastfm:429,soundnet");
    const lastfm = await fetch("https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&artist=x&api_key=k&format=json");
    expect(lastfm.status).toBe(429);
    expect(await lastfm.json()).toMatchObject({ error: 29 });
    const soundnet = await fetch("https://track-analysis.p.rapidapi.com/pktx/spotify/x", { headers: { "x-rapidapi-key": "k" } });
    expect(soundnet.status).toBe(429);
  });
});

describe("mock-only routes", () => {
  const params = <T>(value: T) => ({ params: Promise.resolve(value) });

  it("serve SVG covers and ranged WAV audio in mock mode", async () => {
    const cover = await artworkRoute(new Request("http://localhost"), params({ id: `${MOCK_TRACKS[0].album.id}.svg` }));
    expect(cover.headers.get("content-type")).toContain("image/svg+xml");
    expect(await cover.text()).toContain("LOW TIDE SIGNALS");

    const audio = await audioRoute(new Request("http://localhost", { headers: { range: "bytes=0-3" } }), params({ clip: "deep-house-122-am.wav" }));
    expect(audio.status).toBe(206);
    expect(new TextDecoder().decode(await audio.arrayBuffer())).toBe("RIFF");
  });

  it("404 outside mock mode", async () => {
    vi.stubEnv("MOCK_APIS", "");
    try {
      expect((await artworkRoute(new Request("http://localhost"), params({ id: `${MOCK_TRACKS[0].album.id}.svg` }))).status).toBe(404);
      expect((await audioRoute(new Request("http://localhost"), params({ clip: "deep-house-122-am" }))).status).toBe(404);
    } finally {
      vi.stubEnv("MOCK_APIS", "1");
    }
  });
});
