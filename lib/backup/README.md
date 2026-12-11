# lib/backup — backup and restore (Phase 6b)

All of a visitor's data as one JSON file, restorable on any device, plus a
rotatable read-only **backup link** (a `backup` share token) for pulling it
elsewhere or from a scheduled job. Krate's backup/restore (`qa/KRATE_SPEC.md`
§10), rebuilt on MixInKey's anonymous `client_id` (no PIN).

| File | What |
| --- | --- |
| `format.ts` | The file format: `{ app: "mixinkey", version: 1, exported_at, missing?, data }`, one array per table in `BACKUP_TABLES` (parents first), a fixed column list per table (`TABLE_SPECS`), Zod row checks mirroring the migrations' constraints, caps (25 MB, 50 000 rows a table, 150 000 in all). `parseBackup` explains what's wrong in plain English. Pure. |
| `plan.ts` | `planRestore`: which rows to write, with which ids (see below), and `mergeTaste`. Pure apart from hashing. |
| `store.ts` | `exportBackup` (paged reads, partial when a table is missing), `restoreBackup` (plan → one transaction per restore: `restore_backup_replace` or `restore_backup_merge`), the backup link (`backupToken`, `currentBackupToken`, `revokeBackupToken`, `resolveBackupToken`). |
| `http.ts` | Route plumbing: `withBackupDb`, `backupDownload` (`mixinkey-backup-YYYY-MM-DD.json`), `readRestoreBody` (JSON or gzip via `x-backup-encoding: gzip`, capped), rate limits. |
| `client.ts` | Browser calls for the Settings page (`visitorFetch`), `tokenFromLink`, `restoreSummary`. |

Routes: `GET /api/backup` (download), `POST /api/backup/import` (`{ mode, backup }`
→ `{ mode, tables: { <table>: { added, skipped } }, missing }`),
`GET/POST/DELETE /api/backup/token` (the link: current / make, `{ rotate: true }`
for a new one / turn off), public `GET /api/backup/pull/<token>` (the owner's
backup, read-only). UI: `/settings` → Backup & restore
(`components/settings/backup-restore.tsx`), in the nav's Tools group.

## What's in a backup

`venues` (venue memory: name, city, room, crowd, usual times, residency, your
read of the room), `gigs` (brief, settings, dates, notes, status, prep, review
rating/notes, `mix_url`, its venue), `setlists` + `setlist_tracks`, `favorites`, `comparison_history`
(History), `gig_pool_tracks`, `gig_bench_tracks`, `track_reactions` (🔥/🧊,
never/always, review reactions), `taste_profiles` (quiz answers, learned signals
including what played sets taught, what the ±5 cap holds back and the last
reset, export settings), `perform_sessions`,
`perform_events`, `guest_requests`.

Left out on purpose:
- `share_tokens` — live credentials. A restored backup must not re-open links
  the owner rotated or turned off; make new ones after a restore.
- `research_runs` — job leases, heartbeats and logs, meaningless elsewhere
  (the pool and bench they produced are in the backup).
- `gigs.refilling` (a job flag) and `guest_requests.guest_fingerprint` (a
  server-salted hash used only for rate limits).
- Shared caches (`tracks_cache`, `bridge_cache`, `next_track_cache`,
  `playlist_scan_cache`) — nobody's data.
- What lives only in this browser: Perform mode's outbox and visuals choice,
  the planner's pacing thresholds and arc-line choice, Compatibility's open
  sections, set feedback, the guest page's name/device, and the IndexedDB
  library index and waveform cache (Prep). They are per device by design.
- The phases 10–18 track's public gigs feed (`gig_feeds`, `gig_publications`)
  and mashup ideas: not in the file. A replace keeps the ones whose gig comes
  back. Venues are in (`20261209130000_backup_restore_venues.sql` lets the
  replace restore take them).

Rows never carry `client_id`: a backup belongs to whoever restores it.

## Restore rules

- **Never another visitor's rows.** A row keeps its id when it's already the
  restoring visitor's or nobody's. An id that belongs to someone else becomes
  `derivedId(visitor, id)` (a v8 uuid hashed from both), references follow
  it, and rows are inserted (never upserted), so nothing outside the caller's
  own rows can change. A reference to a row the visitor doesn't own and the
  file doesn't hold is cleared, or the row is dropped when it can't exist
  without it (a pool track without its gig, an event without its session).
- **Merge** adds what's missing and keeps what you have: rows you already have
  are skipped, and so are their pools, benches, set tracks and session events
  (they come with their parent or not at all), and favorites you already
  hearted, and seeded residencies you already have (the file's gigs at one
  point at yours). The taste profile merges field by field: your quiz answers and
  export settings win key by key, learned signals come from the file only when
  yours are empty, with what the cap held back. Each 🔥/🧊 notes the reset
  generation it was learned under, so scores and reactions stay in step. Into
  an account that already has reactions, the merged learning gets a fresh
  generation: the file's reactions that counted come under it (your older ones
  stay cleared), and what counted reactions you already have taught is taken
  back out. When you keep your own learning, the
  file's 🔥/🧊 come as learned under no profile (`UNLEARNED`), so taking one
  back changes none of your scores. A row an earlier restore wrote under a
  derived id is found there again, even once the original id is free.
- **Replace** deletes your rows (children first), then restores the file, in
  one transaction (`restore_backup_replace`). The Settings page asks before it
  does. Tables the file doesn't carry (an older export without venues) are
  left as they are, and then gigs that come back keep their venue.
- **Idempotent:** restoring the same file again changes nothing (derived ids
  are stable, so a second merge recognises the rows from the first).
- **Merge is one transaction too** (`restore_backup_merge`,
  `20261209140000_backup_restore_merge.sql`): a refused row adds nothing, so
  a retry starts over. Merge skips the children of parents you already have,
  so a half-done merge would otherwise leave a set without its tracks for
  good. Before that migration, merge adds rows request by request.
- **Missing tables** (migrations not applied yet): export lists them in
  `missing`; restore skips their rows and reports them, and leaves out
  references into them (a gig's `venue_id`). Favorites, sets and history
  still round-trip. A table absent from a file reads as missing too.
- **Every column is checked** against its database type and constraints
  before anything is written, and jsonb columns must have the shape the app
  reads (a plan is a list of track snapshots). A column a row leaves out takes
  its default.

## Limits

- Before `20261209140000`, a merge goes through Supabase's API request by
  request: a database error part-way through leaves what was written so far.
- Vercel caps a function's request and response at about 4.5 MB. Uploads are
  gzipped in the browser (`CompressionStream`, ~7× smaller); the download is
  not, so a visitor with roughly 100+ dug gigs may outgrow the download on
  Vercel. The demo visitor's backup is ~290 KB (39 KB gzipped).
- Rate limits are in server memory (per instance): the pull link takes 12
  pulls an hour per link and 30 per IP (checked before the token is looked
  up); download and restore take 20 per 10 minutes per visitor.
- A merge after wiping your own data by hand keeps the original ids only if
  nobody else holds them; otherwise the rows come back under derived ids
  (links to the old ids stop working).
