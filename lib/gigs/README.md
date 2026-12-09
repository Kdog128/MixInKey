# lib/gigs — the gig, the core object of the DJ set cycle

A gig has a name, a brief, a date with start/peak/end times, venue and vibe notes, a stage in Dig → Plan → Prep → Perform → Review (`gigs.status`, see `lib/cycle.ts`), and its sets (saved setlists whose `gig_id` points at it). Phase 1 creates gigs and links sets; later phases add the pool, research runs, the perform log and the review to the same gig (tables in `supabase/migrations/*_cycle_*.sql`).

| Module | What it does | Key exports |
| --- | --- | --- |
| `model.ts` | API shape, Zod schemas, row mapping, display helpers. Client + server. | `Gig`, `GigSet`, `GIG_COLUMNS`, `createGigSchema`, `updateGigSchema`, `toGig`, `splitGigsByDate`, `formatGigDate`, `formatGigTimes`, `localIsoDate` |
| `store.ts` | Server data access, always filtered by the visitor's client_id. Linking a set to a digging gig moves it to planned. | `listGigs`, `getGig`, `createGig`, `updateGig`, `deleteGig`, `GigStoreError` |
| `http.ts` | Route plumbing: DB client, Zod body parsing, error → HTTP mapping. | `withGigsDb`, `parseJsonBody`, `isGigId` |
| `client.ts` | Browser calls to `/api/gigs` with the visitor header. | `fetchGigs`, `fetchGig`, `createGig`, `updateGig`, `deleteGig`, `isGigsUnavailable` |

Phase 6 adds the review: `Gig.review` (`rating`, `notes`, `reviewed_at` from the row's `review_*` columns), `reviewGigSchema`, and the status flow — a finished Perform-mode set moves its gig to played, saving the review to reviewed (`lib/review/README.md`). 6b adds `Gig.mix_url` (the recorded mix on SoundCloud or Mixcloud for the shared tracklist, Phase 1's `gigs.mix_url`; PATCH validates it with `lib/mix-embed.ts`, empty clears it) and the gig's read-only share links (`/api/gigs/[id]/share`, `lib/review/share-store.ts`).

Routes: `GET/POST /api/gigs`, `GET/PATCH/DELETE /api/gigs/[id]` (PATCH also takes `status`, `link_set_id`, `unlink_set_id`, `prep`, `mix_url`; create and PATCH take `brief_settings`, validated by `lib/dig/brief.ts`). From Phase 2, `GET /api/gigs` adds each gig's Dig summary (`dig: { pool_count, researching }`) and `GET /api/gigs/[id]` adds its pool, bench and research run (`dig`, see `lib/dig/` and `docs/DIG_API.md`); both still answer when the Dig tables are missing. Pages: `/gigs`, `/gigs/[id]`; the `/perform` launcher lists gigs that have a set.

**Before the migration is applied** (production migrations are applied by hand): the store turns "relation/column does not exist" and PostgREST schema-cache errors into `needs_migration` (logged once), the routes answer 503 with `code: "needs_migration"`, `/gigs` shows a "needs a database update" notice, and `/perform` simply leaves gigs out. Nothing else depends on the gig tables.

Tests: `model.test.ts`, `store.test.ts` (mock DB + missing-table fakes) and `app/api/gigs/route.test.ts`; browser flows in `qa/e2e/gigs.test.mjs`. RLS for the tables is asserted by `pnpm test:db`.
