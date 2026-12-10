-- Explicit Data API grants for every table the Dec 9 migrations create.
--
-- Supabase stopped exposing new `public` tables to the Data API by default:
-- new projects from May 30, 2026, and every existing project from Oct 30,
-- 2026 (https://supabase.com/changelog/45329). A table created after that gets
-- no privileges for anon, authenticated or service_role unless a migration
-- grants them, and Data API queries on it fail with 42501 before RLS is even
-- checked. That includes the app's server, which uses the secret key
-- (service_role) through the Data API. The migrations below relied on the
-- old default grants (code review api-10), so on a project that applied them
-- after the switch, gigs, Dig, Perform logging, sharing, venues, mashup ideas
-- and the paid-call counters can't be read or written.
--
-- Grants only, least privilege. Tables with per-visitor RLS policies (`to
-- anon, authenticated`) go to all three API roles, as the old defaults gave;
-- RLS is unchanged and still keeps visitors apart. Two exceptions are
-- server-only for writes:
--   * research_runs: visitors may read their runs, but only the server
--     writes them. The Dig spend caps count these rows (lib/dig/caps.ts),
--     and a queued run is picked up by the worker, so a visitor writing them
--     directly with the public anon key could undo its counted spend or
--     queue paid research past the caps. The old defaults allowed that.
--   * server-only tables (RLS on, no policy): service_role alone.
-- No sequences are involved (every id is a uuid). The app itself only uses
-- service_role.
-- Granting what a table already has is a no-op, so this is safe on a project
-- that kept the old defaults, and safe to re-run.

grant select, insert, update, delete on table
  public.gigs,
  public.gig_pool_tracks,
  public.gig_bench_tracks,
  public.track_reactions,
  public.taste_profiles,
  public.perform_sessions,
  public.perform_events,
  public.guest_requests,
  public.share_tokens,
  public.gig_feeds,
  public.gig_publications,
  public.venues,
  public.mashup_ideas
to anon, authenticated, service_role;

grant select on table public.research_runs to anon, authenticated, service_role;
grant insert, update, delete on table public.research_runs to service_role;
-- Writes it had from the old defaults, on a project that applied it before the switch.
revoke insert, update, delete, truncate on table public.research_runs from anon, authenticated;

grant select, insert, update, delete on table
  public.playlist_scan_cache,
  public.dj_sets,
  public.recs_research_cache,
  public.recs_ai_usage
to service_role;
