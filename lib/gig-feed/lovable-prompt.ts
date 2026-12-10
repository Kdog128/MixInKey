/**
 * The ready-to-paste Lovable prompt that makes a DJ site read the gigs feed.
 * One source for both copies: the Gigs page's "Copy Lovable prompt" button
 * (with the visitor's real URLs) and `docs/DJ_SITE_SYNC.md` (with
 * placeholders; a test keeps the doc in sync).
 *
 * Key exports: `lovablePrompt`, `EXAMPLE_FEED`, `PROMPT_PLACEHOLDERS`.
 */
import { FEED_VERSION, type GigFeed } from "@/lib/gig-feed/model";

export const PROMPT_PLACEHOLDERS = {
  jsonUrl: "<FEED_JSON_URL>",
  icalUrl: "<FEED_ICAL_URL>",
} as const;

/** A short feed in the real shape, shown to Lovable as the example. */
export const EXAMPLE_FEED: GigFeed = {
  version: FEED_VERSION,
  title: "DJ KYN",
  ical_url: "https://mixinkey.vercel.app/feeds/<token>/gigs.ics",
  generated_at: "2026-12-09T21:30:00.000Z",
  upcoming: [
    {
      id: "5d0c7a52-3f7e-4b1e-9a43-2a1f6c9e8b10",
      title: "Blue Light Friday",
      date: "2026-12-11",
      start_time: "22:00",
      end_time: "02:00",
      timezone: "America/Los_Angeles",
      starts_at: "2026-12-11T22:00:00-08:00",
      ends_at: "2026-12-12T02:00:00-08:00",
      venue: "The Blue Light, San Francisco",
      flyer_url: "https://example.com/flyers/blue-light-friday.jpg",
      tracklist_url: null,
      recording_url: null,
      updated_at: "2026-12-09T20:12:00.000Z",
    },
  ],
  past: [
    {
      id: "9b2e4f10-6c1d-4e8a-b7f3-0d5a1c2e3f40",
      title: "Question Mark Tavern Thursday",
      date: "2026-12-03",
      start_time: null,
      end_time: null,
      timezone: "America/Los_Angeles",
      starts_at: null,
      ends_at: null,
      venue: "Question Mark Tavern",
      flyer_url: null,
      tracklist_url: "https://mixinkey.vercel.app/tracklist/<token>",
      recording_url: "https://www.mixcloud.com/djkyn/question-mark-tavern-thursday/",
      updated_at: "2026-12-04T10:05:00.000Z",
    },
  ],
};

/** The prompt, with the visitor's feed URLs (or `PROMPT_PLACEHOLDERS`). */
export function lovablePrompt({ jsonUrl, icalUrl }: { jsonUrl: string; icalUrl: string }): string {
  return `Add a "Gigs" section to my DJ site that shows my upcoming gigs and my past sets from my MixInKey gigs feed. Read the feed live every time the page loads; don't hard-code any gigs.

Feed (JSON, public, read-only, CORS-enabled, cached for up to 5 minutes):
${jsonUrl}

The same gigs as a calendar people can subscribe to (iCal):
${icalUrl}

The JSON looks like this:
${JSON.stringify(EXAMPLE_FEED, null, 2)}

What the fields mean:
- "title" is my DJ name. "upcoming" is soonest first and "past" is most recent first. Either can be empty.
- "date" is YYYY-MM-DD at the venue. null means the date isn't announced yet: show "Date TBA".
- "start_time" and "end_time" are HH:MM at the venue, or null (then show the date only). If "end_time" is earlier than "start_time", the set ends the next morning. Show times as written, in the venue's time; don't convert them to the visitor's time zone.
- "venue", "flyer_url", "tracklist_url" and "recording_url" can each be null. Hide whatever is missing; never show "null".
- "tracklist_url" and "recording_url" only appear on past gigs.
- Ignore fields you don't use. New fields may be added; "version" stays 1 unless something breaks.

Build this:
1. Upcoming gigs as cards: the date (e.g. "Fri 11 Dec"), the time range (e.g. "22:00–02:00"), the gig name, the venue, and a "Flyer" button when there's a flyer. With no upcoming gigs, show "No gigs announced right now. Check back soon."
2. Past sets below as a compact list: date, gig name and venue, with "Tracklist" and "Listen back" buttons when those links exist. Show the 10 most recent, with a "Show more" button for the rest.
3. A "Subscribe to my gigs calendar" link: the iCal URL with webcal:// in place of https://, plus a smaller "Download .ics" link with the https:// URL.
4. Fetch the feed in the browser with fetch(url). Show a loading skeleton, and if the request fails show "Couldn't load gigs right now." with a retry button. Never show a raw error.
5. Open every external link in a new tab with rel="noopener noreferrer".
6. Match my site's existing fonts, colours and spacing, and make it work well on phones.
7. Keep the two feed URLs in one constant at the top so I can change them later.

Don't add a backend, a database or any API key for this. The feed is public and read-only.`;
}
