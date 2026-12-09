/**
 * The demo seed's past nights: five gigs already played — four reviewed with
 * a rating and notes, the most recent one played and waiting for its review —
 * each with an ended perform session (the plan snapshot and a full event log:
 * tracks started, skips, a swap, off-plan picks, accepted guest requests and
 * crowd reactions), the guest requests it took, a small Dig pool and, on one
 * gig, a 🧊 in Dig. So the review page and pattern recognition
 * (`lib/review/patterns.ts`) have real material in mock mode without anyone
 * performing a set first.
 *
 * The nights are scripted so the patterns are there to find: home keys 8A/9A
 * with +1 moves, most off-plan picks in the last 20 minutes, "Two Step
 * Romance" and "Umoya" in every set, "Somebody Like You Tonight" iced by the
 * crowd every time it's played (and in Dig once), three tracks that keep
 * making the pool but never get played, and the two 5-star sets peaking late
 * while the 2- and 3-star sets peak early.
 *
 * Deterministic apart from row ids; times count back from `mockNow()` and
 * gig dates are local dates in the gig's time zone. No saved sets are
 * linked (sessions carry `setlist_id: null`), so Plan, Prep and the Perform
 * launcher look as they did.
 *
 * Used by `seed.ts` (`MOCK_SEED=demo`). Key exports: `seedPastNights`,
 * `PAST_NIGHTS`.
 */
import { artistLine, MOCK_TRACKS, type MockTrack } from "@/lib/mock/catalog";
import { MOCK_TABLES, materializeRow, type MockTables, type Row } from "@/lib/mock/db/schema";
import { trackRow } from "@/lib/mock/db/seed-dig";
import type { TrackSnapshot } from "@/lib/perform/model";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** One step of a scripted night. `react` is the crowd's [🔥, ❄️, 🙌] while it played. */
interface Step {
  title: string;
  /** Not in the plan: an off-plan pick (from the pool or bench) or a guest's request. */
  off?: "pool" | "bench";
  request?: string;
  /** Planned here but skipped. */
  skip?: boolean;
  /** Planned one place later: swapped in ahead of the next track. */
  swap?: boolean;
  react?: [number, number, number];
}

interface Night {
  name: string;
  daysAgo: number;
  times: { start: string; end: string; peak: string | null };
  brief: string;
  genres: string[];
  venue: string;
  vibe: string;
  review: { rating: number; notes: string } | null;
  steps: Step[];
  /** Planned but never reached. */
  unplayed?: string[];
  /** In the Dig pool but never played. */
  shelf: string[];
  /** Iced in Dig on this gig. */
  iced?: string[];
}

export const PAST_NIGHTS: readonly Night[] = [
  {
    name: "Cellar Sessions",
    daysAgo: 64,
    times: { start: "23:00", end: "01:30", peak: "00:30" },
    brief: "Basement club night, 120 capacity. House into UK garage, keep it moving.",
    genres: ["house", "UK garage"],
    venue: "The Cellar, Mission St. Two CDJs and a DJM, no booth monitor.",
    vibe: "Low ceiling, sweaty, regulars who know their garage.",
    review: { rating: 2, notes: "Went in too hot: peaked before midnight and spent the rest of the night trying to get it back. The vocal house mid-set died." },
    steps: [
      { title: "Kwaito Memory" },
      { title: "Pager", react: [3, 0, 1] },
      { title: "Two Step Romance (feat. Kayla Strand)", react: [5, 0, 2] },
      { title: "Wobble Theory", react: [4, 1, 2] },
      { title: "Overtime" },
      { title: "Somebody Like You Tonight", react: [0, 6, 1] },
      { title: "Jack the Groove" },
      { title: "Lagos Heat" },
      { title: "Umoya", react: [1, 0, 1] },
      { title: "Okada Ride" },
      { title: "Glasshouse" },
      { title: "Backroom Ritual", off: "pool", react: [3, 0, 2] },
      { title: "Rubber Floor" },
      { title: "Ancestors Dance", off: "bench" },
      { title: "Low Tide Signals" },
    ],
    shelf: ["Bassbin Romance", "Funky Bus Home"],
  },
  {
    name: "Sunset Terrace",
    daysAgo: 52,
    times: { start: "17:00", end: "21:00", peak: "20:00" },
    brief: "Rooftop terrace, golden hour into dark. Afro and deep house, slow build.",
    genres: ["Afro house", "deep house"],
    venue: "Terrace at the Hotel Vera. Pioneer XDJ-XZ.",
    vibe: "Starts with dinner, ends dancing.",
    review: { rating: 5, notes: "Perfect slow burn. Held the garage back until the sun was gone and the terrace went off." },
    steps: [
      { title: "Paper Lanterns" },
      { title: "Ashanti Gold" },
      { title: "River Song - Afro Mix", react: [2, 0, 1] },
      { title: "Umoya", react: [3, 0, 2] },
      { title: "Glasshouse" },
      { title: "Lagos Heat" },
      { title: "Danfo Groove" },
      { title: "Brighter Days Ahead", request: "Maya", react: [3, 0, 4] },
      { title: "Thandeka" },
      { title: "Drums of the Valley" },
      { title: "Midnight Telephone", skip: true },
      { title: "Okada Ride" },
      { title: "Jack the Groove", react: [5, 0, 2] },
      { title: "Backroom Ritual" },
      { title: "Two Step Romance (feat. Kayla Strand)", react: [8, 0, 5] },
      { title: "Pager", off: "pool", react: [4, 0, 3] },
      { title: "Garage Gospel", off: "pool", react: [6, 0, 4] },
    ],
    shelf: ["Bassbin Romance", "Funky Bus Home"],
  },
  {
    name: "Halloween Warehouse",
    daysAgo: 39,
    times: { start: "22:00", end: "03:00", peak: "01:00" },
    brief: "Halloween warehouse party, 400 people in costume. Tech house into speed garage.",
    genres: ["tech house", "UK garage", "speed garage"],
    venue: "Pier 70 warehouse. Rented XDJ-XZ, big Funktion-One rig.",
    vibe: "Dark and loud, peak late.",
    review: { rating: 5, notes: "Best night of the year. The speed garage run at the end was the right call." },
    steps: [
      { title: "Kwaito Memory" },
      { title: "Umoya", react: [2, 0, 1] },
      { title: "Glasshouse" },
      { title: "Okada Ride" },
      { title: "Ancestors Dance" },
      { title: "Warehouse Prayer" },
      { title: "Rubber Floor", react: [3, 0, 1] },
      { title: "Backroom Ritual" },
      { title: "Jack the Groove", swap: true },
      { title: "Calle Caliente", react: [4, 0, 3] },
      { title: "Two Step Romance (feat. Kayla Strand)", react: [9, 1, 6] },
      { title: "Pager" },
      { title: "Say It Twice" },
      { title: "Wobble Theory", off: "pool", react: [7, 0, 4] },
      { title: "Sheffield Shuffle", off: "bench", react: [6, 1, 5] },
      { title: "Lights on Lower Marsh", react: [5, 0, 5] },
    ],
    shelf: ["Funky Bus Home", "Midnight Telephone"],
    iced: ["Somebody Like You Tonight"],
  },
  {
    name: "Garage Nation Warm-up",
    daysAgo: 18,
    times: { start: "21:00", end: "23:00", peak: null },
    brief: "Warm-up slot before the Garage Nation headliner. UK garage, don't steal the peak.",
    genres: ["UK garage", "2-step"],
    venue: "Public Works main room. CDJ-3000s.",
    vibe: "Doors crowd, fills up by 22:30.",
    review: { rating: 3, notes: "Forgot it was a warm-up: Speed Trap at 21:30 was too much too early. The request for Rue de la Nuit landed though." },
    steps: [
      { title: "Rooftop in Peckham" },
      { title: "Pirate Radio Sunday" },
      { title: "Two Step Romance (feat. Kayla Strand)", react: [4, 0, 2] },
      { title: "Say It Twice" },
      { title: "Butterflies - Dub Mix" },
      { title: "Speed Trap", react: [5, 0, 3] },
      { title: "Sheffield Shuffle" },
      { title: "Overtime", skip: true },
      { title: "Somebody Like You Tonight", react: [1, 5, 0] },
      { title: "Rue de la Nuit", request: "Jordan", react: [2, 1, 2] },
      { title: "Okada Ride" },
      { title: "Kwaito Memory" },
      { title: "Lagos Heat" },
      { title: "Calle Caliente", off: "pool", react: [3, 0, 1] },
      { title: "Jack the Groove", off: "pool" },
      { title: "Umoya", react: [2, 0, 2] },
    ],
    shelf: ["Bassbin Romance", "Funky Bus Home", "Midnight Telephone"],
  },
  {
    name: "Loft Party",
    daysAgo: 4,
    times: { start: "21:00", end: "01:00", peak: "23:30" },
    brief: "Friend's loft birthday, 60 people. Disco house into garage, requests welcome.",
    genres: ["disco house", "house", "UK garage"],
    venue: "Dogpatch loft. DDJ-400 on a laptop.",
    vibe: "Friends, requests, sing-alongs.",
    review: null,
    steps: [
      { title: "Neon Hearts" },
      { title: "Velvet Rope" },
      { title: "Rue de la Nuit" },
      { title: "Hold the Light - Extended Mix", react: [3, 0, 2] },
      { title: "Piano in the Rain" },
      { title: "Calle Caliente", request: "Priya", react: [5, 0, 4] },
      { title: "Glasshouse", skip: true },
      { title: "Umoya" },
      { title: "Okada Ride" },
      { title: "Two Step Romance (feat. Kayla Strand)", swap: true, react: [8, 0, 6] },
      { title: "Pager" },
      { title: "Overtime", request: "Leo", react: [4, 2, 3] },
      { title: "Discoteca", skip: true },
      { title: "Garage Gospel", off: "pool", react: [5, 0, 3] },
      { title: "Jack the Groove" },
      { title: "Kwaito Memory", off: "bench" },
    ],
    unplayed: ["Low Tide Signals"],
    shelf: ["Funky Bus Home"],
  },
];

function catalogTrack(title: string): MockTrack {
  const track = MOCK_TRACKS.find((t) => t.title === title);
  if (!track || track.missing.size > 0) throw new Error(`[mock-db] Past-night track "${title}" must be in the catalog and known to every provider`);
  return track;
}

/** What Perform mode would have logged about a track: the pipeline's BPM and key, as the pool has them. */
function snapshot(track: MockTrack): TrackSnapshot {
  const row = trackRow(track, false);
  return {
    spotify_id: track.id,
    name: track.title,
    artist: artistLine(track),
    image: row.artwork_url,
    bpm: row.bpm,
    camelot_label: row.camelot,
    duration_ms: track.durationMs,
  };
}

/** Played length: DJs mix out about four fifths of the way through, to the second. */
const playedMs = (track: MockTrack) => Math.round((track.durationMs * 0.8) / 1000) * 1000;

/** Epoch ms of a wall-clock time on a local date in `timeZone`. */
function zonedEpoch(date: string, time: string, timeZone: string): number {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(guess)
      .map((p) => [p.type, p.value])
  );
  const asLocal = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return guess - (asLocal - guess);
}

/** Crowd taps in batches of at most 5 of each, the way guests' pages send them. */
function batches([fire, ice, hands]: [number, number, number]): { fire: number; ice: number; hands: number }[] {
  const out = [];
  for (let i = 0; i < Math.max(fire, ice, hands); i += 5) {
    out.push({ fire: Math.max(0, Math.min(5, fire - i)), ice: Math.max(0, Math.min(5, ice - i)), hands: Math.max(0, Math.min(5, hands - i)) });
  }
  return out;
}

/** The gigs, sessions, events, requests, pools and Dig reactions of the past nights, for one visitor. */
export function seedPastNights(
  tables: MockTables,
  clientId: string,
  { now, timeZone, localDate }: { now: number; timeZone: string; localDate: (ms: number, timeZone: string) => string }
): void {
  const push = (table: keyof typeof MOCK_TABLES, values: Row) => tables[table].push(materializeRow(MOCK_TABLES[table], values));
  const iso = (ms: number) => new Date(ms).toISOString();

  for (const night of PAST_NIGHTS) {
    const gigId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const date = localDate(now - night.daysAgo * DAY, timeZone);
    const start = zonedEpoch(date, night.times.start, timeZone);
    const created = start - 12 * DAY;

    // The plan: what was planned, in planned order (a swapped track was planned one place later).
    const planned = night.steps.filter((s) => !s.off && !s.request);
    const plan: Step[] = [];
    for (let i = 0; i < planned.length; i++) {
      if (planned[i].swap && planned[i + 1]) {
        plan.push(planned[i + 1], planned[i]);
        i++;
      } else plan.push(planned[i]);
    }
    const planSnapshots = [...plan.map((s) => snapshot(catalogTrack(s.title))), ...(night.unplayed ?? []).map((t) => snapshot(catalogTrack(t)))];

    const events: Row[] = [];
    const event = (type: string, at: number, values: Partial<Row> = {}) =>
      events.push({ id: crypto.randomUUID(), client_id: clientId, session_id: sessionId, type, at: iso(at), created_at: iso(at), source: "manual", payload: {}, ...values });
    let at = start;
    let position = 0;
    const counts = { played: 0, skipped: 0, off_plan: 0, requests: 0 };
    for (const step of night.steps) {
      const track = catalogTrack(step.title);
      const snap = snapshot(track);
      const base = { spotify_id: track.id, track: snap };
      if (step.skip) {
        event("skipped", at - 90_000, { ...base, position });
        counts.skipped++;
        continue;
      }
      if (step.swap) event("swapped", at - 120_000, { ...base, position, from_position: position + 1 });
      let payload: Row = {};
      if (step.off) {
        event("off_plan", at - 150_000, { ...base, position, payload: { reason: "Best fit for right now", off_plan: step.off } });
        payload = { off_plan: step.off };
        counts.off_plan++;
      }
      if (step.request) {
        const requestId = crypto.randomUUID();
        const score = 70 + ((step.title.length * 7) % 25);
        event("request_accepted", at - 4 * MINUTE, { ...base, position, payload: { request_id: requestId, score, guest: step.request } });
        payload = { request_id: requestId };
        counts.requests++;
        push("guest_requests", {
          id: requestId,
          client_id: clientId,
          session_id: sessionId,
          gig_id: gigId,
          kind: "request",
          status: "played",
          spotify_id: track.id,
          title: snap.name,
          artist: snap.artist,
          track: { ...snap, album: track.album.name, original_bpm: snap.bpm, musical_key: track.camelot.musicalKey, preview_url: null },
          guest_name: step.request,
          score,
          created_at: iso(at - 9 * MINUTE),
          decided_at: iso(at - 4 * MINUTE),
        });
      }
      if (position === 0) event("session_started", at, { payload: { tracks: planSnapshots.length } });
      event("track_started", at, { ...base, position, from_position: position ? position - 1 : null, payload });
      batches(step.react ?? [0, 0, 0]).forEach((batch, i) =>
        event("crowd_reaction", at + (40 + i * 25) * 1000, { ...base, track: null, position, source: "crowd", payload: { counts: batch } })
      );
      counts.played++;
      at += playedMs(track);
      position++;
    }
    const end = at;
    event("session_ended", end, { payload: { ...counts, unplayed: night.unplayed?.length ?? 0 } });

    push("gigs", {
      id: gigId,
      client_id: clientId,
      name: night.name,
      brief: night.brief,
      brief_settings: { genres: [...night.genres], popularity: 45 },
      gig_date: date,
      start_time: `${night.times.start}:00`,
      end_time: `${night.times.end}:00`,
      peak_time: night.times.peak ? `${night.times.peak}:00` : null,
      timezone: timeZone,
      venue_notes: night.venue,
      vibe_notes: night.vibe,
      status: night.review ? "reviewed" : "played",
      review_rating: night.review?.rating ?? null,
      review_notes: night.review?.notes ?? null,
      reviewed_at: night.review ? iso(end + DAY) : null,
      created_at: iso(created),
      updated_at: iso(night.review ? end + DAY : end),
    });
    push("perform_sessions", {
      id: sessionId,
      client_id: clientId,
      gig_id: gigId,
      setlist_id: null,
      mode: "perform",
      status: "ended",
      plan: planSnapshots,
      settings: {},
      started_at: iso(start),
      ended_at: iso(end),
      created_at: iso(start),
      updated_at: iso(end),
    });
    for (const row of events) push("perform_events", row);

    // The Dig pool: everything planned or picked from it, plus the tracks that never made the set.
    const poolTitles = [...new Set([...plan.map((s) => s.title), ...(night.unplayed ?? []), ...night.steps.filter((s) => s.off === "pool").map((s) => s.title), ...night.shelf])];
    poolTitles.forEach((title, i) => {
      const { log: _log, ...row } = trackRow(catalogTrack(title), false);
      push("gig_pool_tracks", { ...row, reason: `${row.genres[0]} at ${row.bpm} for ${night.name}.`, client_id: clientId, gig_id: gigId, position: i, created_at: iso(created + HOUR + i * 400) });
    });
    for (const title of night.iced ?? []) {
      const track = catalogTrack(title);
      const { log: _log, ...snapshot } = trackRow(track, false);
      push("track_reactions", { client_id: clientId, gig_id: gigId, context: "dig", reaction: "ice", spotify_id: track.id, title: track.title, artist: artistLine(track), track: snapshot, created_at: iso(created + 2 * HOUR) });
    }
  }
}

