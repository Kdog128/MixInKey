/**
 * Builds the public gigs feed from published gigs (pure): venue-local times
 * turned into instants, upcoming and past, and links that only make sense
 * after the show (tracklist, recording) kept to past gigs.
 *
 * Used by `lib/gig-feed/store.ts`. Key exports: `buildGigFeed`,
 * `FeedSource`, `zonedIso`, `addDays`.
 */
import { FEED_VERSION, type FeedGig, type GigFeed, type Publication } from "@/lib/gig-feed/model";

/** A published gig and what's attached to it. */
export interface FeedSource {
  gig: {
    id: string;
    name: string;
    gig_date: string | null;
    start_time: string | null;
    end_time: string | null;
    timezone: string | null;
    mix_url: string | null;
    updated_at: string;
  };
  publication: Publication & { updated_at: string };
  /** The gig's shared MixInKey tracklist page, if it has a live tracklist share token. */
  sharedTracklistUrl: string | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` plus `days`. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Minutes `timeZone` is ahead of UTC at `utcMs` (−480 for PST). */
function offsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcMs);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return Math.round((wall - utcMs) / 60_000);
}

/**
 * The venue-local wall-clock `date` `time` in `timeZone`, as ISO 8601 with
 * that moment's offset ("2026-12-11T22:00:00-08:00"). Without a zone the
 * time stays floating ("2026-12-11T22:00:00").
 */
export function zonedIso(date: string, time: string, timeZone: string | null): string {
  const local = `${date}T${time.slice(0, 5)}:00`;
  if (!timeZone) return local;
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  // Twice: the offset at the guessed instant can differ from the one at the real instant near a DST change.
  const offset = offsetMinutes(wall - offsetMinutes(wall, timeZone) * 60_000, timeZone);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Today's `YYYY-MM-DD` in `timeZone` (UTC without one). */
function today(now: Date, timeZone: string | null): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function schedule(gig: FeedSource["gig"]) {
  const { gig_date: date, start_time: start, end_time: end, timezone } = gig;
  if (!date) return { startsAt: null, endsAt: null, endDate: null };
  const endDate = start && end && end <= start ? addDays(date, 1) : date;
  return {
    startsAt: start ? zonedIso(date, start, timezone) : null,
    endsAt: end ? zonedIso(endDate, end, timezone) : null,
    endDate,
  };
}

/**
 * Over once its end time has passed; without an end time, once the day it
 * ends on is over in its own zone. Undated gigs are still to come.
 */
function isPast(gig: FeedSource["gig"], now: Date): boolean {
  const { endsAt, endDate } = schedule(gig);
  if (endsAt && gig.timezone) return Date.parse(endsAt) <= now.getTime();
  return endDate != null && endDate < today(now, gig.timezone);
}

function toFeedGig({ gig, publication, sharedTracklistUrl }: FeedSource, past: boolean): FeedGig {
  const { startsAt, endsAt } = schedule(gig);
  const times = publication.show_times;
  return {
    id: gig.id,
    title: gig.name,
    date: gig.gig_date,
    start_time: times ? gig.start_time : null,
    end_time: times ? gig.end_time : null,
    timezone: gig.timezone,
    starts_at: times ? startsAt : null,
    ends_at: times ? endsAt : null,
    venue: publication.venue,
    flyer_url: publication.flyer_url,
    tracklist_url: past ? (sharedTracklistUrl ?? publication.tracklist_url) : null,
    recording_url: past ? gig.mix_url : null,
    updated_at: [gig.updated_at, publication.updated_at].sort().at(-1)!,
  };
}

/** The public feed: upcoming soonest first (undated last), past most recent first. */
export function buildGigFeed(
  sources: FeedSource[],
  { title, icalUrl, now = new Date() }: { title: string; icalUrl: string; now?: Date }
): GigFeed {
  const upcoming: FeedGig[] = [];
  const past: FeedGig[] = [];
  for (const source of sources) {
    const over = isPast(source.gig, now);
    (over ? past : upcoming).push(toFeedGig(source, over));
  }
  const key = (g: FeedGig) => `${g.date ?? "9999-99-99"} ${g.starts_at ?? ""}`;
  upcoming.sort((a, b) => key(a).localeCompare(key(b)));
  past.sort((a, b) => key(b).localeCompare(key(a)));
  return { version: FEED_VERSION, title, ical_url: icalUrl, generated_at: now.toISOString(), upcoming, past };
}
