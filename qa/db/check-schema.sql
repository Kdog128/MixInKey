-- Read-only check of a database against supabase/migrations/.
--
-- Paste into the Supabase SQL editor (or `psql -f`). It only reads the system
-- catalogs, so it is safe on production. One row per object a migration file
-- creates, with `present` true/false. Any `false` means that file (or part of
-- it) hasn't been applied; every file is safe to run again, so apply it.
--
-- When you add a migration, add its tables, columns, policies and functions
-- to the list below (docs/MIGRATIONS.md). `pnpm test:db` runs this file after
-- the migrations and fails if anything is missing.

with expected(version, kind, name) as (
  values
    ('20261209010000', 'table', 'playlist_scan_cache'),
    ('20261209020000', 'table', 'gigs'),
    ('20261209020000', 'column', 'setlists.gig_id'),
    ('20261209020000', 'policy', 'gigs.gigs_visitor'),
    ('20261209020000', 'function', 'mixinkey_client_id()'),
    ('20261209020000', 'function', 'mixinkey_set_updated_at()'),
    ('20261209020100', 'table', 'gig_pool_tracks'),
    ('20261209020100', 'table', 'gig_bench_tracks'),
    ('20261209020100', 'table', 'track_reactions'),
    ('20261209020100', 'table', 'taste_profiles'),
    ('20261209020100', 'table', 'research_runs'),
    ('20261209020100', 'policy', 'gig_pool_tracks.gig_pool_tracks_visitor'),
    ('20261209020100', 'policy', 'gig_bench_tracks.gig_bench_tracks_visitor'),
    ('20261209020100', 'policy', 'track_reactions.track_reactions_visitor'),
    ('20261209020100', 'policy', 'taste_profiles.taste_profiles_visitor'),
    ('20261209020100', 'policy', 'research_runs.research_runs_visitor'),
    ('20261209020100', 'function', 'claim_research_run(text,integer,uuid)'),
    ('20261209020100', 'function', 'heartbeat_research_run(uuid,text,integer)'),
    ('20261209020200', 'table', 'perform_sessions'),
    ('20261209020200', 'table', 'perform_events'),
    ('20261209020200', 'table', 'guest_requests'),
    ('20261209020200', 'policy', 'perform_sessions.perform_sessions_visitor'),
    ('20261209020200', 'policy', 'perform_events.perform_events_visitor'),
    ('20261209020200', 'policy', 'guest_requests.guest_requests_visitor'),
    ('20261209020300', 'table', 'share_tokens'),
    ('20261209020300', 'policy', 'share_tokens.share_tokens_visitor'),
    ('20261209020300', 'function', 'shared_gig(text)'),
    ('20261209030000', 'table', 'dj_sets'),
    ('20261209030000', 'table', 'recs_research_cache'),
    ('20261209030000', 'table', 'recs_ai_usage'),
    ('20261209030000', 'function', 'recs_ai_take_run(text,integer)'),
    ('20261209030500', 'column', 'research_runs.candidates'),
    ('20261209030500', 'column', 'research_runs.cursor'),
    ('20261209030500', 'column', 'research_runs.searches'),
    ('20261209030500', 'column', 'research_runs.cached_from'),
    ('20261209050000', 'table', 'gig_feeds'),
    ('20261209050000', 'table', 'gig_publications'),
    ('20261209050000', 'policy', 'gig_feeds.gig_feeds_visitor'),
    ('20261209050000', 'policy', 'gig_publications.gig_publications_visitor'),
    ('20261209060000', 'table', 'venues'),
    ('20261209060000', 'column', 'gigs.venue_id'),
    ('20261209060000', 'policy', 'venues.venues_visitor'),
    ('20261209060000', 'function', 'mixinkey_gig_venue_same_client()'),
    ('20261209070000', 'table', 'mashup_ideas'),
    ('20261209070000', 'policy', 'mashup_ideas.mashup_ideas_visitor'),
    -- Kdog128/MixInKey#31 (Phases 6–8). Files that only replace an earlier function (110000, 120000, 130000, 150000)
    -- or drop retired drafts (160000) add no row: their objects are already listed.
    ('20261209040000', 'function', 'shared_tracklist(text)'),
    ('20261209045000', 'table', 'festival_lookups'),
    ('20261209045000', 'policy', 'festival_lookups.festival_lookups_visitor_read'),
    ('20261209046000', 'table', 'account_links'),
    ('20261209046000', 'table', 'client_claims'),
    ('20261209046000', 'policy', 'account_links.account_links_own'),
    ('20261209046000', 'policy', 'client_claims.client_claims_own'),
    ('20261209046000', 'function', 'client_data_counts(text)'),
    ('20261209046000', 'function', 'account_claim_preview(uuid,text)'),
    ('20261209046000', 'function', 'claim_client_data(uuid,text,text)'),
    ('20261209047000', 'function', 'mixinkey_owns_setlist(uuid)'),
    ('20261209047000', 'policy', 'perform_sessions.perform_sessions_own_setlist_insert'),
    ('20261209047000', 'policy', 'perform_sessions.perform_sessions_own_setlist_update'),
    ('20261209090000', 'function', 'restore_backup_replace(text,jsonb)'),
    ('20261209140000', 'function', 'restore_backup_merge(text,jsonb)'),
    ('20261209170000', 'function', 'start_research_run(text,uuid,jsonb)'),
    ('20261209180000', 'function', 'patch_taste_learned(text,jsonb,jsonb)'),
    ('20261211000000', 'table', 'visitor_claim_keys'),
    ('20261210000000', 'function', 'dig_renumber(text,text,jsonb)'),
    ('20261210010000', 'table', 'recs_golden_seeds'),
    ('20261210010000', 'table', 'recs_golden_ratings'),
    ('20261210010000', 'table', 'recs_golden_runs'),
    ('20261210020000', 'column', 'taste_profiles.learned_overflow'),
    ('20261210020000', 'column', 'taste_profiles.learned_reset_at'),
    ('20261210020000', 'function', 'recs_record_reaction(text,text,uuid,text,text[],uuid[],jsonb,jsonb,jsonb,timestamptz)'),
    ('20261210030000', 'column', 'tracks_cache.isrc'),
    ('20261210030000', 'column', 'tracks_cache.duration_ms'),
    ('20261210030000', 'column', 'tracks_cache.energy'),
    ('20261210030000', 'column', 'tracks_cache.danceability'),
    ('20261210030000', 'column', 'tracks_cache.instrumental'),
    ('20261210030000', 'column', 'tracks_cache.label'),
    ('20261210030000', 'column', 'tracks_cache.deezer_id'),
    ('20261210030000', 'column', 'tracks_cache.confidence'),
    ('20261210030000', 'column', 'tracks_cache.sources'),
    ('20261210030000', 'column', 'tracks_cache.canonical_id'),
    ('20261210030000', 'column', 'tracks_cache.checked_at')
)
select
  e.version,
  e.kind,
  e.name,
  case e.kind
    when 'table' then to_regclass('public.' || e.name) is not null
    when 'column' then exists (
      select 1 from information_schema.columns c
       where c.table_schema = 'public'
         and c.table_name = split_part(e.name, '.', 1)
         and c.column_name = split_part(e.name, '.', 2))
    when 'policy' then exists (
      select 1 from pg_policies p
       where p.schemaname = 'public'
         and p.tablename = split_part(e.name, '.', 1)
         and p.policyname = split_part(e.name, '.', 2))
    when 'function' then to_regprocedure('public.' || e.name) is not null
  end as present,
  -- RLS must be on for every table a migration creates.
  case when e.kind = 'table' then
    coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || e.name)), false)
  end as rls_on,
  -- Functions production hardened with search_path = '' (and shared_gig's security definer).
  case when e.kind = 'function' then
    (select array_to_string(p.proconfig, ', ') from pg_proc p where p.oid = to_regprocedure('public.' || e.name))
  end as settings
from expected e
order by e.version, e.kind, e.name;
