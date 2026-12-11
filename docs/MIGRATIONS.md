# Database migrations

MixInKey's Supabase schema lives in `supabase/migrations/`, one file per change, named `<version>_<name>.sql` with a 14-digit version (`YYYYMMDDHHMMSS`). This page covers how those files reach production, the rules for writing one, and how to check any database against them.

## How production is migrated

**Production is not migrated by the Supabase CLI.** The owner applies each file by hand through the Supabase API (the SQL editor), one file at a time, in version order. So:

- Production's migration history (`supabase_migrations.schema_migrations`) has **different version numbers** from the file names here. Don't compare the two, and don't trust `supabase migration list` for production.
- `supabase db push` would see every file as new. It works only because every file is safe to run again (below), and it needs `--include-all` because some versions are older than ones already recorded. Prefer the SQL editor, one file at a time.
- A pull request that adds a file lists the files to apply, in order, in its description. Apply them **before** merging: merging deploys code that expects them. Every database-backed feature shows a "needs the database update" state instead of failing while its tables are missing.
- Agents never apply anything to production, and no migration touches `sf7x7_*` tables.

### Applied to production directly (no file)

These were run in the SQL editor and have no migration of their own:

- **8 foreign-key indexes** on `comparisons`, `favorites`, `setlist_tracks` and `setlists` (pre-existing tables that the files here don't create).
- **`search_path = ''`** on `mixinkey_client_id()`, `mixinkey_set_updated_at()` and `mixinkey_gig_venue_same_client()`. The files that create these functions now pin the same setting (`20261209020000_cycle_gigs.sql`, `20261209060000_venues.sql`), so re-running a file can't undo it. `create or replace function` without a `set` clause resets the function's settings.

To see the indexes on production: `select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' and tablename in ('comparisons', 'favorites', 'setlist_tracks', 'setlists') order by 1, 2;`

## Status

| Version | File | Creates | Production |
| --- | --- | --- | --- |
| 20261209010000 | `playlist_scan_cache` | `playlist_scan_cache` (recs: playlist co-occurrence cache) | applied |
| 20261209020000 | `cycle_gigs` | `gigs`, `setlists.gig_id`, `mixinkey_client_id()`, `mixinkey_set_updated_at()` | applied |
| 20261209020100 | `cycle_dig` | `gig_pool_tracks`, `gig_bench_tracks`, `track_reactions`, `taste_profiles`, `research_runs`, `claim_research_run()`, `heartbeat_research_run()` | applied |
| 20261209020200 | `cycle_perform` | `perform_sessions`, `perform_events`, `guest_requests` | applied |
| 20261209020300 | `cycle_share` | `share_tokens`, `shared_gig()` | applied |
| 20261209030000 | `recs_research` | `dj_sets`, `recs_research_cache`, `recs_ai_usage`, `recs_ai_take_run()` | applied |
| 20261209030500 | `dig_research_state` | `research_runs.candidates`, `cursor`, `searches`, `cached_from` | applied |
| 20261209050000 | `gig_feed` | `gig_feeds`, `gig_publications` | applied |
| 20261209060000 | `venues` | `venues`, `gigs.venue_id`, `mixinkey_gig_venue_same_client()` | applied |
| 20261209070000 | `mashup_ideas` | `mashup_ideas` (Phase 16) | applied (production's `/api/mashup-ideas` answers 200 since Dec 10) |
| 20261210000000 | `dig_renumber` | `dig_renumber()` (atomic pool/bench reorder, Kdog128/MixInKey#91) | merged Dec 10; confirm with `check-schema.sql` |
| 20261210010000 | `recs_golden` | `recs_golden_seeds`, `recs_golden_ratings`, `recs_golden_runs` (the recs lab) | merged Dec 10 with the recs chain (#120); confirm with `check-schema.sql` |
| 20261210020000 | `recs_record_reaction` | `taste_profiles.learned_overflow`, `learned_reset_at`, `recs_record_reaction()` | merged Dec 10 with #120; confirm with `check-schema.sql` |
| 20261210030000 | `perform_sessions_setlist_owner` | replaces the `perform_sessions_visitor` policy so a session's set must be the visitor's own (review fix, Kdog128/MixInKey#144) | merged Dec 11 |
| 20261210040000 | `data_api_grants` | explicit Data API grants for every Dec 9 table (Supabase no longer grants new tables by default; #145) | merged Dec 11, **urgent** if your project has the new default |
| 20261210050000 | `research_runs_outlive_gig` | `research_runs.gig_id` foreign key no longer deletes a gig's spend history (#147) | merged Dec 11 |
| 20261210060000 | `tracks_cache_quality` | quality columns on `tracks_cache` (cache builder, #112). First merged as `20261210010000` (taken by `recs_golden`), then `20261210030000` (taken by #144 in the same minute); SQL unchanged | merged Dec 10; confirm with `check-schema.sql` |

Pending in open pull requests (apply before merging that PR, in this order): Kdog128/MixInKey#31 (Phases 6–8) brings `20261209040000_review_share`, `20261209045000_festival_lookups`, `20261209046000_accounts_claim`, `20261209047000_share_scope_set_owner`, `20261209080000_accounts_claim_all_tables` and `20261209090000_backup_restore_replace`. Its description is the source of truth for that list.

Versions are unique and sort in the order the files should run. A new file takes a version later than every existing one. If two branches pick the same version, the one merged second renames its file; the SQL doesn't change.

## Writing a migration

Every file must be **add-only** and **safe to run again**:

| Instead of | Write |
| --- | --- |
| `create table t (…)` | `create table if not exists public.t (…)` |
| `alter table t add column c …` | `alter table public.t add column if not exists c …` |
| `create index i on …` | `create index if not exists i on …` |
| `create function f() …` | `create or replace function public.f() … set search_path = ''` (schema-qualify everything in the body) |
| `create trigger tr …` | `create or replace trigger tr …` |
| `create policy p on t …` | the guarded block below |
| `insert into t …` (seed rows) | `insert … on conflict do nothing` |

```sql
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'gigs' and policyname = 'gigs_visitor'
  ) then
    create policy gigs_visitor on public.gigs
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (client_id = public.mixinkey_client_id());
  end if;
end $$;
```

Also:
- RLS on for every new table. Visitor data is scoped by `client_id = public.mixinkey_client_id()` (the `x-client-id` header). Server-only tables (caches, usage counters) get RLS with no policies, and the server reads them with the secret key.
- Never change or drop an existing column, and never touch `sf7x7_*`.
- Changing a function that's already applied means a new file with `create or replace`, not an edit to the old file. Once a file is applied, the only edits allowed are ones that make it safe to re-run without changing what it does.
- Add the file's objects to `qa/db/check-schema.sql`, and add assertions in `qa/db/assertions-<feature>.sql`.

## Checking a database against the files

**Locally (every change):** `pnpm test:db` (`qa/db/test-migrations.sh`) creates a throwaway Postgres 15 (`PG_BIN`, default `/usr/lib/postgresql/15/bin`; no Docker). It:
1. loads a Supabase-like bootstrap and production's pre-existing tables as inferred from the code (`qa/db/baseline-inferred.sql`);
2. applies every file in version order, **then all of them again**, which fails on anything that isn't re-runnable;
3. runs the RLS and behaviour assertions (`qa/db/assertions*.sql`);
4. runs `qa/db/check-schema.sql` and fails if any object is missing or a table has RLS off.

**Production (read-only):** paste `qa/db/check-schema.sql` into the Supabase SQL editor. It only reads the system catalogs and returns one row per object a file creates:
- `present = false` means that file hasn't been applied. Every file is safe to run again, so apply it.
- `rls_on = false` on a table is a security problem; turn RLS on.
- `settings` shows each function's pinned `search_path`.

**Production's real schema in the local harness:** from a machine linked to the project, `supabase db dump --schema public -f prod-schema.sql`, then `BASELINE_SQL=prod-schema.sql pnpm test:db`. This applies the files on top of a copy of production's schema, never production itself. It is where legacy columns or constraints the inferred baseline doesn't know about would show up.
