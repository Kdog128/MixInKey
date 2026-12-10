/**
 * The gigs feed as an iCalendar file (RFC 5545) people can subscribe to
 * (pure). Timed gigs are written in UTC, so no VTIMEZONE is needed; gigs
 * without a time (or with times hidden) are all-day events; undated gigs are
 * left out. Lines are CRLF-terminated and folded at 75 octets.
 *
 * Used by `lib/gig-feed/serve.ts`. Key exports: `gigFeedToICal`,
 * `escapeText`, `foldLine`.
 */
import { addDays } from "@/lib/gig-feed/feed";
import type { FeedGig, GigFeed } from "@/lib/gig-feed/model";

/** TEXT value escaping: backslash, semicolon, comma, newline. */
export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const encoder = new TextEncoder();

/** Folds a content line at 75 octets (continuations start with a space), never inside a UTF-8 character. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      octets = 0;
    }
    current += char;
    octets += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

/** "20261212T060000Z" for an instant with an offset; "20261211T220000" for a floating local time. */
function dateTime(iso: string): string {
  const floating = !/[+-]\d\d:\d\d$|Z$/.test(iso);
  const value = floating ? iso : new Date(iso).toISOString().replace(/\.\d{3}Z$/, "Z");
  return value.replace(/[-:]/g, "");
}

const dateValue = (date: string) => date.replace(/-/g, "");

function event(gig: FeedGig & { date: string }): string[] {
  const links = [
    ["Flyer", gig.flyer_url],
    ["Tracklist", gig.tracklist_url],
    ["Recording", gig.recording_url],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  const url = gig.tracklist_url ?? gig.recording_url ?? gig.flyer_url;

  const when = gig.starts_at
    ? [`DTSTART:${dateTime(gig.starts_at)}`, ...(gig.ends_at ? [`DTEND:${dateTime(gig.ends_at)}`] : [])]
    : [`DTSTART;VALUE=DATE:${dateValue(gig.date)}`, `DTEND;VALUE=DATE:${dateValue(addDays(gig.date, 1))}`];

  return [
    "BEGIN:VEVENT",
    `UID:${gig.id}@mixinkey`,
    `DTSTAMP:${dateTime(gig.updated_at)}`,
    ...when,
    `SUMMARY:${escapeText(gig.title)}`,
    ...(gig.venue ? [`LOCATION:${escapeText(gig.venue)}`] : []),
    ...(links.length ? [`DESCRIPTION:${escapeText(links.map(([label, href]) => `${label}: ${href}`).join("\n"))}`] : []),
    ...(url ? [`URL:${url}`] : []),
    "END:VEVENT",
  ];
}

export function gigFeedToICal(feed: GigFeed): string {
  const name = feed.title ? `${feed.title} — gigs` : "Gigs";
  const gigs = [...feed.upcoming, ...feed.past].filter((gig): gig is FeedGig & { date: string } => gig.date != null);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MixInKey//Gigs feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...gigs.flatMap(event),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
