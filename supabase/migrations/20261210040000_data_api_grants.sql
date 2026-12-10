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
-- Grants only, matching what the old defaults gave: tables with per-visitor
-- RLS policies (`to anon, authenticated`) to all three API roles; server-only
-- tables (RLS on, no policy) to service_role alone. RLS is unchanged and still
-- keeps visitors apart. No sequences are involved (every id is a uuid).
-- Granting what a table already has is a no-op, so this is safe on a project
-- that kept the old defaults, and safe to re-run.

grant select, insert, update, delete on table
  public.gigs,
  public.gig_pool_tracks,
  public.gig_bench_tracks,
  public.track_reactions,
  public.taste_profiles,
  public.research_runs,
  public.perform_sessions,
  public.perform_events,
  public.guest_requests,
  public.share_tokens,
  public.gig_feeds,
  public.gig_publications,
  public.venues,
  public.mashup_ideas
to anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.playlist_scan_cache,
  public.dj_sets,
  public.recs_research_cache,
  public.recs_ai_usage
to service_role;
