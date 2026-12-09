import { describe, expect, it } from "vitest";
import { mixEmbed, mixUrlSchema, poolShareView, tracklistView, type SharedPoolRow, type SharedTracklistRow } from "@/lib/review/share";

const snap = (id: string, name: string, bpm: number | null, camelot: string | null, extra: Record<string, unknown> = {}) => ({ spotify_id: id, name, artist: `${name} Artist`, image: `https://i.example/${id}.jpg`, bpm, camelot_label: camelot, duration_ms: 240000, ...extra });
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 5, 22, 0) + minutes * 60000).toISOString();
const started = (minute: number, position: number, track: ReturnType<typeof snap>, payload: { off_plan?: string; request?: boolean } = {}) => ({
  type: "track_started",
  at: at(minute),
  position,
  source: "manual",
  spotify_id: track.spotify_id,
  track,
  payload: { off_plan: payload.off_plan ?? null, request: payload.request ?? false },
});

function row(overrides: Partial<SharedTracklistRow> = {}): SharedTracklistRow {
  return {
    gig: { name: "Sunset Terrace", gig_date: "2026-12-05", start_time: "22:00", end_time: "02:00", status: "reviewed", mix_url: null },
    session: { started_at: at(0), ended_at: at(70), status: "ended", plan: ["a", "b", "c"] },
    events: [
      started(0, 0, snap("a", "Opener", 122, "8A")),
      started(5, 1, snap("x", "Wrong One", 140, "1B")),
      { type: "back", at: at(5.5), position: 0, source: "manual", spotify_id: null, track: null, payload: { off_plan: null, request: false } },
      started(6, 1, snap("b", "Second", 124, "9A")),
      started(65, 2, snap("r", "Guest Pick", 125, "9A"), { request: true }),
      started(68.5, 3, snap("o", "Bench Pick", 131, "4B"), { off_plan: "bench" }),
      { type: "session_ended", at: at(70), position: null, source: "manual", spotify_id: null, track: null, payload: { off_plan: null, request: false } },
    ],
    ...overrides,
  };
}

describe("tracklistView", () => {
  it("numbers the played tracks with timestamps from the top, BPM, key and the mix into each", () => {
    const view = tracklistView(row());
    expect(view.tracks.map((t) => [t.number, t.timestamp, t.title, t.bpm, t.camelot, t.musical_key, t.source])).toEqual([
      [1, "0:00", "Opener", 122, "8A", "Am", "plan"],
      [2, "6:00", "Second", 124, "9A", "Em", "plan"],
      [3, "1:05:00", "Guest Pick", 125, "9A", "Em", "request"],
      [4, "1:08:30", "Bench Pick", 131, "4B", "Ab", "off_plan"],
    ]);
    expect(view.tracks[0].transition).toBeNull();
    expect(view.tracks[1].transition).toMatchObject({ label: "Smooth Mix", bpmDelta: 2 });
    expect(view.tracks[3].transition).toMatchObject({ kind: "hard_transition" });
    expect(view.tracks[0]).toMatchObject({ artist: "Opener Artist", artwork_url: "https://i.example/a.jpg", offset_ms: 0 });
    expect(view.set).toEqual({ started_at: at(0), ended_at: at(70), live: false, length_ms: 70 * 60000, length: "1:10:00" });
    expect(view.gig).toEqual({ name: "Sunset Terrace", gig_date: "2026-12-05", start_time: "22:00", end_time: "02:00", status: "reviewed" });
    expect(view.mix).toBeNull();
  });

  it("a track that isn't in the plan reads off-plan even without a payload; missing BPM/key gives no badge", () => {
    const view = tracklistView(row({ session: { started_at: at(0), ended_at: null, status: "live", plan: ["a"] }, events: [started(0, 0, snap("a", "Opener", 122, "8A")), started(4, 1, snap("zz", "Unplanned", null, null))] }));
    expect(view.tracks.map((t) => t.source)).toEqual(["plan", "off_plan"]);
    expect(view.tracks[1]).toMatchObject({ transition: null, bpm: null, camelot: null, musical_key: null });
    expect(view.set).toMatchObject({ live: true, length: "8:00" }); // an open log's last track gets its 4 minutes
  });

  it("an unplayed gig has no set and no tracks; a mix link becomes its player", () => {
    const view = tracklistView(row({ session: null, events: [], gig: { ...row().gig, mix_url: "https://soundcloud.com/dj-kyn/sunset-terrace" } }));
    expect(view.set).toBeNull();
    expect(view.tracks).toEqual([]);
    expect(view.mix).toMatchObject({ provider: "soundcloud", url: "https://soundcloud.com/dj-kyn/sunset-terrace" });
  });

  it("tolerates odd track snapshots (missing name, string BPM)", () => {
    const view = tracklistView(row({ events: [{ ...started(0, 0, snap("a", "", 122, "8A")), track: { spotify_id: "a", bpm: "122" } }] }));
    expect(view.tracks[0]).toMatchObject({ title: "Unknown track", artist: "", bpm: null, artwork_url: null });
  });
});

describe("poolShareView", () => {
  it("keeps the name, date and tracks with key names, never the brief", () => {
    const shared: SharedPoolRow & { gig: { brief: string } } = {
      scope: "pool",
      gig: { name: "Loft Party", gig_date: "2026-12-12", status: "digging", brief: "private brief" },
      pool: [
        { position: 0, title: "One", artist: "A", mix: "Extended Mix", bpm: 124, musical_key: null, camelot: "8A", genres: ["house", "deep house", "garage", "uk"], artwork_url: null, is_wildcard: false },
        { position: 1, title: "Two", artist: "B", mix: "", bpm: null, musical_key: "F# minor", camelot: null, genres: null, artwork_url: "https://i.example/2.jpg", is_wildcard: true },
      ],
    };
    const view = poolShareView(shared);
    expect(view.gig).toEqual({ name: "Loft Party", gig_date: "2026-12-12" });
    expect(view.tracks).toEqual([
      { number: 1, title: "One", artist: "A", mix: "Extended Mix", artwork_url: null, bpm: 124, camelot: "8A", musical_key: "Am", genres: ["house", "deep house", "garage"] },
      { number: 2, title: "Two", artist: "B", mix: null, artwork_url: "https://i.example/2.jpg", bpm: null, camelot: "11A", musical_key: "F#m", genres: [] },
    ]);
    expect(JSON.stringify(view)).not.toContain("private brief");
  });
});

describe("mixEmbed", () => {
  it("SoundCloud tracks and sets → the official widget, canonical link", () => {
    const track = mixEmbed(" https://m.soundcloud.com/dj-kyn/sunset-terrace?si=abc#t=1 ");
    expect(track).toMatchObject({ provider: "soundcloud", url: "https://soundcloud.com/dj-kyn/sunset-terrace", height: 166 });
    const embed = new URL(track!.embed_url);
    expect(embed.origin + embed.pathname).toBe("https://w.soundcloud.com/player/");
    expect(embed.searchParams.get("url")).toBe("https://soundcloud.com/dj-kyn/sunset-terrace");
    expect(embed.searchParams.get("auto_play")).toBe("false");
    expect(mixEmbed("https://www.soundcloud.com/dj-kyn/sets/halloween")?.url).toBe("https://soundcloud.com/dj-kyn/sets/halloween");
  });

  it("Mixcloud shows → the official player widget", () => {
    const show = mixEmbed("https://www.mixcloud.com/djkyn/garage-nation-warm-up/");
    expect(show).toMatchObject({ provider: "mixcloud", url: "https://www.mixcloud.com/djkyn/garage-nation-warm-up/", height: 120 });
    const embed = new URL(show!.embed_url);
    expect(embed.origin + embed.pathname).toBe("https://player-widget.mixcloud.com/widget/iframe/");
    expect(embed.searchParams.get("feed")).toBe("/djkyn/garage-nation-warm-up/");
    expect(mixEmbed("https://mixcloud.com/djkyn/show")?.url).toBe("https://www.mixcloud.com/djkyn/show/");
  });

  it.each([
    ["http (not https)", "http://soundcloud.com/dj/set"],
    ["another host", "https://soundcloud.com.evil.example/dj/set"],
    ["a lookalike host", "https://evilsoundcloud.com/dj/set"],
    ["the short-link host", "https://on.soundcloud.com/AbCd"],
    ["the widget itself", "https://w.soundcloud.com/player/?url=x"],
    ["credentials", "https://user:pw@soundcloud.com/dj/set"],
    ["a port", "https://soundcloud.com:8443/dj/set"],
    ["a profile, not a track", "https://soundcloud.com/dj-kyn"],
    ["a deep SoundCloud path", "https://soundcloud.com/dj/likes/x"],
    ["a Mixcloud profile", "https://www.mixcloud.com/djkyn/"],
    ["a deep Mixcloud path", "https://www.mixcloud.com/djkyn/show/extra/"],
    ["javascript", "javascript:alert(1)"],
    ["junk", "not a url"],
    ["empty", ""],
  ])("rejects %s", (_label, url) => {
    expect(mixEmbed(url)).toBeNull();
  });

  it("an encoded character stays inside the player's url parameter", () => {
    expect(new URL(mixEmbed("https://soundcloud.com/dj/set%22x")!.embed_url).searchParams.get("url")).toBe("https://soundcloud.com/dj/set%22x");
  });

  it("mixUrlSchema: empty clears, a good link is stored canonical, anything else is a validation error", () => {
    expect(mixUrlSchema.parse("  ")).toBeNull();
    expect(mixUrlSchema.parse("https://m.soundcloud.com/dj/set")).toBe("https://soundcloud.com/dj/set");
    expect(mixUrlSchema.safeParse("https://youtube.com/watch?v=1").success).toBe(false);
  });
});
