# lib/venues — venue memory

Phase 13 (phases 10–18 track). Venues are first-class: a name, city, room size, typical crowd, usual set times and whether it's a residency. Each venue's profile is learned from the gigs reviewed there (peak time, peak BPM range, genres and tracks that landed, what got iced), and the DJ's own read of the room wins field by field. A gig picks its venue; its Dig brief can start from the venue's profile, and recommendations use it as context. DJ KYN's residencies, The Blue Light and Question Mark Tavern, are seeded for every visitor.

| Module | What it does | Key exports |
| --- | --- | --- |
| `model.ts` | Shapes and Zod schemas: venues, the list's per-venue stats, the DJ's overrides, the learned and effective profiles, the gig ↔ venue view; the seeded residencies. Client + server. | `Venue`, `VenueSummary`, `VenueOverrides`, `ProfileTrack`, `LearnedProfile`, `VenueProfile`, `VenueGig`, `VenueDetail`, `GigVenue`, `VENUE_COLUMNS`, `SEED_VENUES`, `toVenue`, `effectiveProfile`, `createVenueSchema`, `updateVenueSchema`, `setGigVenueSchema` |
| `learn.ts` | What reviewed gigs teach (pure). Inputs are each gig's perform log (`track_started`, `crowd_reaction`) and its review reactions. A gig's peak is the hour with the most 🔥/🙌 taps, or the hour around its planned peak; across gigs, medians. | `learnVenueProfile`, `GigLog`, `CROWD_SCORE`, `REVIEW_SCORE` |
| `brief.ts` | The profile as context (pure): the opening of a Dig brief, and recommendations from `lib/recs` with iced tracks dropped and the room's peak tempo first. | `briefFromVenue`, `orderForVenue` |
| `store.ts` | Server data access (service key, always filtered by client_id): list (seeding the residencies once), the list with each venue's stats, create, edit and archive, a venue's detail with its learned profile, a gig's venue. Independent reads run in parallel: a venue's detail is at most four round trips. | `listVenues`, `listVenueSummaries`, `createVenue`, `updateVenue`, `getVenueDetail`, `getGigVenue`, `setGigVenue`, `VENUES_NEEDS_MIGRATION_MESSAGE` |
| `client.ts` | Browser calls with the visitor header. | `fetchVenues`, `createVenue`, `fetchVenue`, `updateVenue`, `fetchGigVenue`, `setGigVenue` |

Routes: `GET/POST /api/venues` (the list carries each venue's `stats`: gig count, last and next gig split at `?today=` (the browser's date), peak BPM range and top genres; `?archived=1` includes archived), `GET/PATCH /api/venues/[id]`, `GET/PUT /api/gigs/[id]/venue`. UI: **Venues** in the nav's You group (`/venues` redirects there): `/gigs/venues` (list with stats, new venue, show archived) and `/gigs/venues/[id]` (`components/venues/venue-detail.tsx`, whose header and outline render before the venue loads); the gig page's **Venue** card (`gig-venue-card.tsx`, with **Manage venues**); `venue-profile-summary.tsx` and `venue-fit-tracks.tsx` are shared by both.

Tables (`supabase/migrations/20261209060000_venues.sql`): `venues` (one row per room; `profile` holds the DJ's overrides as JSON, `seed_key` makes the residency seed idempotent, `archived_at` instead of deletes) and `gigs.venue_id` (on delete set null; a trigger rejects another visitor's venue). Until the migration is applied the store reports `needs_migration`: the Venue card and pages say so, and gigs work as before.

The learned profile is computed on read, so it updates as soon as a gig is marked reviewed; only `reviewed` gigs count. It reads what the cycle phases write:
- Phase 5 (Perform) writes `perform_events`:
  - `track_started` with Phase 5's track snapshot {spotify_id, name, artist, image, bpm, camelot_label}. Genres come from `tracks_cache`. `title`, `camelot` and `genres` on the snapshot are accepted too.
  - `crowd_reaction`, one event per guest's batch of taps, with `payload.counts` {fire, ice, hands}. A single `payload.reaction` (`fire`, `hands`, `ice` or the emoji) also counts.
- Phase 6 (Review) writes `track_reactions` with context `review`, and marks the gig `reviewed`.

The mock demo's reviewed gig, Question Mark Tavern Thursday (`lib/mock/db/seed-venues.ts`), is logged in Phase 5's format.

Tests: `learn.test.ts`, `store.test.ts` (mock DB, missing-table fakes), `qa/e2e/venues.test.mjs`, and RLS in `qa/db/assertions-venues.sql` (`pnpm test:db`).
