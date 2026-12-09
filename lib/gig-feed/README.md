# lib/gig-feed — the public gigs feed

Phase 14 (phases 10–18 track). A visitor turns on a public feed and ticks which gigs go in it; their DJ site reads `/feeds/<token>/gigs.json` and fans subscribe to `/feeds/<token>/gigs.ics`. After a show, the feed links the gig's tracklist. User guide, feed format and the ready-to-paste Lovable prompt: `docs/DJ_SITE_SYNC.md`.

| Module | What it does | Key exports |
| --- | --- | --- |
| `model.ts` | Shapes and Zod schemas: the owner's feed settings, a gig's publication, the public feed. Client + server. | `FeedSettings`, `Publication`, `PublishedGig`, `FeedGig`, `GigFeed`, `FEED_VERSION`, `feedSettingsSchema`, `publicationSchema` |
| `feed.ts` | Builds the feed (pure): venue-local times to instants (DST-safe, past midnight), upcoming vs past, tracklist and recording links on past gigs only. | `buildGigFeed`, `FeedSource`, `zonedIso`, `addDays` |
| `ical.ts` | The feed as RFC 5545 iCalendar (pure): UTC times, all-day events for untimed gigs, escaping, 75-octet folding. | `gigFeedToICal`, `escapeText`, `foldLine` |
| `lovable-prompt.ts` | The Lovable prompt, used by the Gigs page and copied into the doc (a test keeps them equal). | `lovablePrompt`, `EXAMPLE_FEED`, `PROMPT_PLACEHOLDERS` |
| `store.ts` | Server data access (service key, always filtered by client_id): feed on/off/rename/new link, publish/unpublish, the public read by token. | `getFeed`, `saveFeed`, `deleteFeed`, `getPublication`, `savePublication`, `deletePublication`, `loadPublicFeed`, `feedUrls`, `tracklistUrl` |
| `serve.ts` | The public responses: CORS open, 5-minute cache, `noindex`, 404 for unknown tokens. | `serveGigFeed` |
| `client.ts` | Browser calls with the visitor header. | `fetchFeed`, `saveFeed`, `deleteFeed`, `fetchPublication`, `savePublication`, `deletePublication` |

Routes: `GET/PUT/DELETE /api/gig-feed`, `GET/PUT/DELETE /api/gigs/[id]/publication`, and the public `GET /feeds/[token]/gigs.json` and `gigs.ics`. UI: `components/gig-feed/` (the feed card on `/gigs`, the publication card on `/gigs/[id]`).

Tables (`supabase/migrations/20261209050000_gig_feed.sql`): `gig_feeds` (one per visitor: token, name) and `gig_publications` (one per public gig: venue, show times, flyer and tracklist links). They're separate from `gigs`, so gigs keep working before the migration is applied; until then the store reports `needs_migration` and the cards say so. The tracklist link prefers the gig's newest live `tracklist` share token (Phase 6's page, `tracklistUrl`) over a pasted one.

Tests: `feed.test.ts`, `ical.test.ts`, `store.test.ts` (mock DB, missing-table fakes), `lovable-prompt.test.ts`, `app/api/gig-feed/route.test.ts`, `qa/e2e/gig-feed.test.mjs`, and RLS in `qa/db/assertions-gig-feed.sql` (`pnpm test:db`).
