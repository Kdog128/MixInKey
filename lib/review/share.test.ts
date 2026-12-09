import { describe, expect, it } from "vitest";
import { poolShareView, tracklistView, type SharedPoolRow, type SharedTracklistRow } from "@/lib/review/share";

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
        {
          position: 1, title: "Two", artist: "B", mix: "", bpm: null, musical_key: "F# minor", camelot: null, genres: null, artwork_url: "https://i.example/2.jpg", is_wildcard: true,
          sources: [
            { kind: "web", label: "Beatport", url: "https://www.beatport.com/track/two/1" },
            { kind: "web", label: "SoundCloud", url: "https://soundcloud.com/b/two" },
            { kind: "web", label: "Hypeddit", url: "https://hypeddit.com.evil.io/b/two" },
          ],
        },
      ],
    };
    const view = poolShareView(shared);
    expect(view.gig).toEqual({ name: "Loft Party", gig_date: "2026-12-12" });
    expect(view.tracks).toEqual([
      { number: 1, title: "One", artist: "A", mix: "Extended Mix", artwork_url: null, bpm: 124, camelot: "8A", musical_key: "Am", genres: ["house", "deep house", "garage"], links: {} },
      { number: 2, title: "Two", artist: "B", mix: null, artwork_url: "https://i.example/2.jpg", bpm: null, camelot: "11A", musical_key: "F#m", genres: [], links: { soundcloud: "https://soundcloud.com/b/two" } },
    ]);
    expect(JSON.stringify(view)).not.toContain("private brief");
    expect(JSON.stringify(view)).not.toContain("beatport");
  });
});
