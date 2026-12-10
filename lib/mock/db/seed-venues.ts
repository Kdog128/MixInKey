/**
 * Demo venues for the mock-mode seed (Phase 13): the two residencies with
 * made-up room details, Blue Light Friday at The Blue Light, and a reviewed
 * Thursday at Question Mark Tavern last week with a perform log (tracks
 * started, crowd 🔥/🙌/❄️ taps) and review reactions, so the venue's learned
 * profile has something to show. Mock only: the real seed is names only
 * (`SEED_VENUES` in `lib/venues/model.ts`).
 *
 * Used by `seed.ts` (`seedClientTables`). Key export: `seedDemoVenues`,
 * `DEMO_PAST_GIG`.
 */
import { zonedIso } from "@/lib/gig-feed/feed";
import { artistLine } from "@/lib/mock/catalog";
import { MOCK_TABLES, materializeRow, type MockTables, type Row } from "@/lib/mock/db/schema";
import { cachedReading, DEMO_GIG_TIMEZONE, localDate, seedTrack } from "@/lib/mock/db/seed";

const DAY = 24 * 60 * 60 * 1000;

export const DEMO_PAST_GIG = {
  name: "Question Mark Tavern Thursday",
  daysAgo: 6,
  times: { start: "21:00", end: "01:00", peak: "23:30" },
  /** [venue-local start, title]; after midnight is the next day. */
  plays: [
    ["21:00", "Night Garden"],
    ["21:35", "Sunset over Durban"],
    ["22:10", "Ashanti Gold"],
    ["22:40", "Umoya"],
    ["23:05", "Rooftop in Peckham"],
    ["23:30", "Pirate Radio Sunday"],
    ["23:55", "Overtime"],
    ["00:25", "Okada Ride"],
  ],
  /** [venue-local time, a guest's batch of taps]. */
  crowd: [
    ["22:15", { ice: 2 }],
    ["23:10", { hands: 1 }],
    ["23:35", { fire: 2 }],
    ["23:40", { hands: 1 }],
    ["00:00", { fire: 1 }],
    ["00:05", { fire: 1 }],
  ],
  reviews: [
    ["Pirate Radio Sunday", "fire"],
    ["Overtime", "up"],
    ["Okada Ride", "down"],
  ],
} as const;

export function seedDemoVenues(tables: MockTables, clientId: string, now: number, blueLightGigId: string): void {
  const rows = (table: keyof typeof MOCK_TABLES, values: Row) => tables[table].push(materializeRow(MOCK_TABLES[table], values));
  const iso = (ms: number) => new Date(ms).toISOString();
  const blueLight = crypto.randomUUID();
  const tavern = crypto.randomUUID();
  const created = iso(now - 30 * DAY);

  rows("venues", {
    id: blueLight,
    client_id: clientId,
    seed_key: "the-blue-light",
    name: "The Blue Light",
    city: "San Francisco",
    room_size: 150,
    typical_crowd: "Friday regulars, mid-20s to 30s, here for UK garage and house",
    usual_start: "22:00:00",
    usual_end: "02:00:00",
    timezone: DEMO_GIG_TIMEZONE,
    residency: true,
    profile: { works: "Vocal garage after midnight", avoid: "Anything over 132 BPM" },
    created_at: created,
    updated_at: created,
  });
  rows("venues", {
    id: tavern,
    client_id: clientId,
    seed_key: "question-mark-tavern",
    name: "Question Mark Tavern",
    city: "San Francisco",
    room_size: 90,
    typical_crowd: "Thursday locals; they dance once the groove settles",
    usual_start: "21:00:00",
    usual_end: "01:00:00",
    timezone: DEMO_GIG_TIMEZONE,
    residency: true,
    created_at: created,
    updated_at: created,
  });
  const gig = tables.gigs.find((g) => g.id === blueLightGigId);
  if (gig) gig.venue_id = blueLight;

  const past = DEMO_PAST_GIG;
  const date = localDate(now - past.daysAgo * DAY, DEMO_GIG_TIMEZONE);
  const next = localDate(now - (past.daysAgo - 1) * DAY, DEMO_GIG_TIMEZONE);
  const at = (hhmm: string) => Date.parse(zonedIso(hhmm < "12:00" ? next : date, hhmm, DEMO_GIG_TIMEZONE));
  const gigId = crypto.randomUUID();
  const reviewed = iso(at(past.times.end) + 10 * 60 * 60 * 1000);
  rows("gigs", {
    id: gigId,
    client_id: clientId,
    name: past.name,
    brief: "Thursday at the Tavern: groove first, vocals once it fills up.",
    gig_date: date,
    start_time: `${past.times.start}:00`,
    end_time: `${past.times.end}:00`,
    peak_time: `${past.times.peak}:00`,
    timezone: DEMO_GIG_TIMEZONE,
    status: "reviewed",
    review_rating: 4,
    review_notes: "Garage landed after 23:00; the Afro house warm-up went on too long.",
    reviewed_at: reviewed,
    venue_id: tavern,
    created_at: iso(at(past.times.start) - 7 * DAY),
    updated_at: reviewed,
  });

  const sessionId = crypto.randomUUID();
  rows("perform_sessions", {
    id: sessionId,
    client_id: clientId,
    gig_id: gigId,
    status: "ended",
    started_at: iso(at(past.times.start)),
    ended_at: iso(at(past.times.end)),
  });
  past.plays.forEach(([time, title], position) => {
    const track = seedTrack(title);
    const { reading } = cachedReading(track);
    rows("perform_events", {
      client_id: clientId,
      session_id: sessionId,
      type: "track_started",
      at: iso(at(time)),
      position,
      source: "controller",
      spotify_id: track.id,
      // Phase 5's snapshot (`snapshotTrack` in lib/perform/model.ts); genres come from tracks_cache.
      track: { spotify_id: track.id, name: track.title, artist: artistLine(track), image: null, bpm: reading.bpm, camelot_label: reading.camelot.label },
      payload: {},
    });
  });
  // Phase 5 logs each guest's batch of taps as one event with `payload.counts`.
  for (const [time, counts] of past.crowd) {
    rows("perform_events", {
      client_id: clientId,
      session_id: sessionId,
      type: "crowd_reaction",
      at: iso(at(time)),
      source: "crowd",
      payload: { counts: { fire: 0, ice: 0, hands: 0, ...counts } },
    });
  }
  for (const [title, reaction] of past.reviews) {
    const track = seedTrack(title);
    rows("track_reactions", {
      client_id: clientId,
      gig_id: gigId,
      context: "review",
      reaction,
      spotify_id: track.id,
      title: track.title,
      artist: artistLine(track),
      created_at: reviewed,
    });
  }
}
