# Gig sync to your DJ site

MixInKey can publish your gigs as a **public feed**, so your DJ site (kyn-gigs.lovable.app) shows upcoming gigs and past tracklists without you copying anything over. Phase 14; code in `lib/gig-feed/` (see its README).

## Turn it on

1. **Gigs** → **Public gigs feed**: enter the name to publish under (e.g. DJ KYN) and press **Turn on feed**.
2. Open a gig → **Public feed**: tick **Show this gig on my public feed**, and fill in what the public should see:
   - **Venue (public).** Your venue notes stay private.
   - **Flyer link** (optional).
   - **Show set times.** Untick it to publish the date only.
   - After the show: **Tracklist link**, e.g. 1001Tracklists, Mixcloud or SoundCloud. Once MixInKey's shareable tracklist page exists (Phase 6), sharing a gig's tracklist attaches that page instead, automatically.
3. Back on **Gigs**, copy the feed URLs, or press **Copy Lovable prompt** and paste it into Lovable. The prompt below is the same one with placeholders.

Only gigs you tick appear. Turning the feed off stops both URLs; which gigs are public is kept for next time. **New links** replaces both URLs, for example if a link leaked. The old ones then stop working, so update your site and tell calendar subscribers.

## The feed

| URL | What | For |
| --- | --- | --- |
| `https://<site>/feeds/<token>/gigs.json` | JSON (below) | your site |
| `https://<site>/feeds/<token>/gigs.ics` | iCalendar (RFC 5545) | Google Calendar, Apple Calendar, Outlook: subscribe with `webcal://` |

- **Public and read-only.** Anyone with the URL can read it. The token is 32 random characters (192 bits), so the URL can't be guessed. No login or API key.
- **CORS is open** (`Access-Control-Allow-Origin: *`), so a site can fetch the JSON from the browser.
- **Cached** for a minute (`Cache-Control: public, max-age=60, s-maxage=60`), never served stale. A change shows on your site within about a minute, and a replaced or turned-off URL stops working within a minute. Calendar apps poll on their own schedule; the file asks for hourly refreshes, and Google Calendar can take up to a day.
- Kept out of search engines (`X-Robots-Tag: noindex`).
- An unknown, replaced or turned-off URL returns **404** with `{ "error": … }`. If the database update hasn't been applied to the site yet, it returns 503.

### JSON

```json
{
  "version": 1,
  "title": "DJ KYN",
  "ical_url": "https://mixinkey.vercel.app/feeds/<token>/gigs.ics",
  "generated_at": "2026-12-09T21:30:00.000Z",
  "upcoming": [
    {
      "id": "5d0c7a52-3f7e-4b1e-9a43-2a1f6c9e8b10",
      "title": "Blue Light Friday",
      "date": "2026-12-11",
      "start_time": "22:00",
      "end_time": "02:00",
      "timezone": "America/Los_Angeles",
      "starts_at": "2026-12-11T22:00:00-08:00",
      "ends_at": "2026-12-12T02:00:00-08:00",
      "venue": "The Blue Light, San Francisco",
      "flyer_url": "https://example.com/flyers/blue-light-friday.jpg",
      "tracklist_url": null,
      "recording_url": null,
      "updated_at": "2026-12-09T20:12:00.000Z"
    }
  ],
  "past": [
    {
      "id": "9b2e4f10-6c1d-4e8a-b7f3-0d5a1c2e3f40",
      "title": "Question Mark Tavern Thursday",
      "date": "2026-12-03",
      "start_time": null,
      "end_time": null,
      "timezone": "America/Los_Angeles",
      "starts_at": null,
      "ends_at": null,
      "venue": "Question Mark Tavern",
      "flyer_url": null,
      "tracklist_url": "https://mixinkey.vercel.app/tracklist/<token>",
      "recording_url": "https://www.mixcloud.com/djkyn/question-mark-tavern-thursday/",
      "updated_at": "2026-12-04T10:05:00.000Z"
    }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `version` | `1`. Fields may be added without a bump; a breaking change bumps it. |
| `title` | The name you publish under. |
| `ical_url` | The same gigs as a calendar. |
| `generated_at` | When this response was built (UTC). |
| `upcoming` | Gigs that haven't ended yet, soonest first. Undated gigs come last. |
| `past` | Gigs that have ended, most recent first. A set that runs past midnight stays upcoming until its end time. |
| `id` | Stable id of the gig (also the calendar event's `UID`). |
| `title` | The gig's name. |
| `date` | `YYYY-MM-DD` at the venue, or `null` while the date is to be announced. |
| `start_time`, `end_time` | `HH:MM` at the venue, or `null` when unknown or hidden. An end before the start is the next morning. |
| `timezone` | IANA zone of those times, e.g. `America/Los_Angeles`. |
| `starts_at`, `ends_at` | The same moments as ISO 8601 with the venue's offset, e.g. `2026-12-11T22:00:00-08:00`; `null` when the time is. |
| `venue` | The public venue, or `null`. |
| `flyer_url` | Or `null`. |
| `tracklist_url` | Past gigs only: the shared MixInKey tracklist if there is one, else the link you pasted, else `null`. |
| `recording_url` | Past gigs only: the SoundCloud/Mixcloud recording on the gig (Phase 6), or `null`. |
| `updated_at` | When the gig or what's published about it last changed (UTC). |

Never in the feed: your visitor id, the brief, venue and vibe notes, the set and its tracks, prep, review notes, and gigs you haven't made public.

### iCal

One event per dated gig: the gig's name, the public venue as the location, and flyer, tracklist and recording links in the description. A timed gig is written in UTC, so calendars show it at the right local time anywhere. With times hidden or unknown, it's an all-day event. Undated gigs aren't in the calendar.

## Lovable prompt (ready to paste)

Replace the two placeholders with your URLs from **Gigs → Public gigs feed**, or use **Copy Lovable prompt** there, which fills them in.

```text
Add a "Gigs" section to my DJ site that shows my upcoming gigs and my past sets from my MixInKey gigs feed. Read the feed live every time the page loads; don't hard-code any gigs.

Feed (JSON, public, read-only, CORS-enabled, cached for up to 5 minutes):
<FEED_JSON_URL>

The same gigs as a calendar people can subscribe to (iCal):
<FEED_ICAL_URL>

The JSON looks like this:
{
  "version": 1,
  "title": "DJ KYN",
  "ical_url": "https://mixinkey.vercel.app/feeds/<token>/gigs.ics",
  "generated_at": "2026-12-09T21:30:00.000Z",
  "upcoming": [
    {
      "id": "5d0c7a52-3f7e-4b1e-9a43-2a1f6c9e8b10",
      "title": "Blue Light Friday",
      "date": "2026-12-11",
      "start_time": "22:00",
      "end_time": "02:00",
      "timezone": "America/Los_Angeles",
      "starts_at": "2026-12-11T22:00:00-08:00",
      "ends_at": "2026-12-12T02:00:00-08:00",
      "venue": "The Blue Light, San Francisco",
      "flyer_url": "https://example.com/flyers/blue-light-friday.jpg",
      "tracklist_url": null,
      "recording_url": null,
      "updated_at": "2026-12-09T20:12:00.000Z"
    }
  ],
  "past": [
    {
      "id": "9b2e4f10-6c1d-4e8a-b7f3-0d5a1c2e3f40",
      "title": "Question Mark Tavern Thursday",
      "date": "2026-12-03",
      "start_time": null,
      "end_time": null,
      "timezone": "America/Los_Angeles",
      "starts_at": null,
      "ends_at": null,
      "venue": "Question Mark Tavern",
      "flyer_url": null,
      "tracklist_url": "https://mixinkey.vercel.app/tracklist/<token>",
      "recording_url": "https://www.mixcloud.com/djkyn/question-mark-tavern-thursday/",
      "updated_at": "2026-12-04T10:05:00.000Z"
    }
  ]
}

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

Don't add a backend, a database or any API key for this. The feed is public and read-only.
```

## Notes

- **Privacy.** A public feed is public: anyone who has the URL sees every gig you tick. Publish a venue only when the gig is announced.
- **Tracklist links.** The shared MixInKey tracklist page is Phase 6's (0–9 track). The feed links `/tracklist/<token>` for the gig's newest live `tracklist` share token; if Phase 6 serves the page somewhere else, change `tracklistUrl()` in `lib/gig-feed/store.ts`.
- **Database.** `supabase/migrations/20261209050000_gig_feed.sql` adds `gig_feeds` and `gig_publications` (add-only, RLS on). Until it's applied, the feed cards say so and gigs keep working.
- **Mock mode** (`pnpm dev:mock`) serves the feed from the in-memory database, so all of this works with no keys.
