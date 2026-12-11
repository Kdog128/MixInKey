-- Assertions for the recommendation engine's server-only tables
-- (20261209010000_playlist_scan_cache.sql, 20261209030000_recs_research.sql,
-- 20261210010000_recs_golden.sql, 20261210020000_recs_record_reaction.sql). Run by qa/db/test-migrations.sh after
-- assertions.sql, with the same helpers (snapshot.sql). Uses its own rows.
--
-- Only the server touches these tables, with the secret key (service_role,
-- which bypasses RLS). RLS is on with no policies, so visitors (anon,
-- authenticated) can neither read nor write them.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- ─── 1. Structure (as postgres) ─────────────────────────────────────────────

select qa.ok(
  'recs structure: RLS on, no policies, on every recs table',
  count(*) = 7 and bool_and(c.relrowsecurity) and not bool_or(exists (
    select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
  )),
  string_agg(format('%s rls=%s', c.relname, c.relrowsecurity), '; ')
)
  from pg_class c
 where c.relnamespace = 'public'::regnamespace
   and c.relname in ('playlist_scan_cache', 'dj_sets', 'recs_research_cache', 'recs_ai_usage',
                     'recs_golden_seeds', 'recs_golden_ratings', 'recs_golden_runs')
   and c.relkind = 'r';

select qa.ok(
  'recs structure: recs_ai_take_run runs for the server only',
  has_function_privilege('service_role', 'public.recs_ai_take_run(text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.recs_ai_take_run(text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.recs_ai_take_run(text, integer)', 'execute')
);

select qa.ok(
  'recs structure: taste_profiles keeps what the cap holds back and when learned taste was reset',
  count(*) = 2,
  string_agg(column_name || ' ' || data_type, '; ')
)
  from information_schema.columns
 where table_schema = 'public' and table_name = 'taste_profiles'
   and ((column_name = 'learned_overflow' and data_type = 'jsonb' and is_nullable = 'NO')
     or (column_name = 'learned_reset_at' and data_type = 'timestamp with time zone'));

select qa.ok(
  'recs structure: recs_record_reaction runs for the server only',
  has_function_privilege('service_role', 'public.recs_record_reaction(text, text, uuid, text, text[], uuid[], jsonb, jsonb, jsonb, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.recs_record_reaction(text, text, uuid, text, text[], uuid[], jsonb, jsonb, jsonb, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.recs_record_reaction(text, text, uuid, text, text[], uuid[], jsonb, jsonb, jsonb, timestamptz)', 'execute')
);

-- ─── 2. The server (service_role) reads and writes ──────────────────────────

-- A gig for Dig's reactions (created as postgres: the server's routes check ownership themselves).
insert into public.gigs (id, client_id, name) values ('00000000-0000-4000-8000-0000000000aa', 'qa-client', 'QA gig');

set role service_role;

select qa.scalar_is(
  'recs server: the golden set is the test pair plus 20 tracks',
  $$select count(*) || ' seeds, first ' || min(id) filter (where position = 1) from public.recs_golden_seeds$$,
  '21 seeds, first dont-believe-it'
);

select qa.succeeds(
  'recs server: saves a golden rating',
  $$insert into public.recs_golden_ratings (seed_id, pick_key, pick_name, pick_artist, rating)
    values ('qa-seed', 'static bloom|kilo harbor', 'Static Bloom', 'Kilo Harbor', 1)$$
);
select qa.succeeds(
  'recs server: re-rating a pick replaces it',
  $$insert into public.recs_golden_ratings (seed_id, pick_key, pick_name, pick_artist, rating)
    values ('qa-seed', 'static bloom|kilo harbor', 'Static Bloom', 'Kilo Harbor', -1)
    on conflict (seed_id, pick_key) do update set rating = excluded.rating$$
);
select qa.scalar_is(
  'recs server: one rating per seed and song',
  $$select string_agg(rating::text, ',') from public.recs_golden_ratings where seed_id = 'qa-seed'$$,
  '-1'
);
select qa.succeeds(
  'recs server: saves a golden run',
  $$insert into public.recs_golden_runs (engine, score, liked, disliked, unrated, seeds, details)
    values ('qa', 0.83, 0.92, 0.08, 0, 4, '[]')$$
);
select qa.scalar_is(
  'recs server: daily AI cap stops at the cap',
  $$select string_agg(public.recs_ai_take_run('qa-scope', 2)::text, ',' order by n) from generate_series(1, 3) n$$,
  'true,true,false'
);
select qa.scalar_is(
  'recs server: saves a 🔥 and its learning together',
  $$select public.recs_record_reaction('qa-client', 'recs', null, 'qa-track', '{fire,ice}', '{}',
      '{"reaction": "fire", "track_key": "t::a", "title": "T", "artist": "A", "track": {"genres": ["house"]}}',
      '{"artists": {"a": 1}, "styles": {}, "notes": []}', '{"artists": {"a": 2}, "styles": {}}', null)::text$$,
  'true'
);
select qa.scalar_is(
  'recs server: keeps what the cap holds back with the learned taste',
  $$select learned_overflow->'artists'->>'a' from public.taste_profiles where client_id = 'qa-client'$$,
  '2'
);
select qa.scalar_is(
  'recs server: the row (with its snapshot) and the taste are both saved',
  $$select count(*) || ' ' || min(r.track->'genres'->>0) || ' ' || min(t.learned->'artists'->>'a')
      from public.track_reactions r join public.taste_profiles t using (client_id)
     where r.client_id = 'qa-client' and r.context = 'recs' and r.spotify_id = 'qa-track'$$,
  '1 house 1'
);
select qa.scalar_is(
  'recs server: a 🔥 worked out from a stale read (a double tap) saves nothing',
  $$select public.recs_record_reaction('qa-client', 'recs', null, 'qa-track', '{fire,ice}', '{}',
      '{"reaction": "fire", "track_key": "t::a", "title": "T", "artist": "A", "track": {}}',
      '{"artists": {"a": 2}, "styles": {}, "notes": []}', null, null)::text$$,
  'false'
);
select qa.scalar_is(
  'recs server: a take-back from a stale taste saves nothing',
  $$select public.recs_record_reaction('qa-client', 'recs', null, 'qa-track', '{fire,ice}',
      (select array_agg(id) from public.track_reactions where client_id = 'qa-client'),
      null, '{"artists": {}, "styles": {}, "notes": []}', null, '2000-01-01T00:00:00Z')::text$$,
  'false'
);
select qa.scalar_is(
  'recs server: stale saves changed nothing',
  $$select count(*) || ' ' || min(t.learned->'artists'->>'a')
      from public.track_reactions r join public.taste_profiles t using (client_id) where r.client_id = 'qa-client'$$,
  '1 1'
);
select qa.scalar_is(
  'recs server: a take-back from a current read removes the row and its learning',
  $$select public.recs_record_reaction('qa-client', 'recs', null, 'qa-track', '{fire,ice}',
      (select array_agg(id) from public.track_reactions where client_id = 'qa-client'),
      null, '{"artists": {}, "styles": {}, "notes": []}', '{"artists": {}, "styles": {}}',
      (select updated_at from public.taste_profiles where client_id = 'qa-client'))::text$$,
  'true'
);
select qa.scalar_is(
  'recs server: after the take-back, no row and no learning are left',
  $$select (select count(*) from public.track_reactions where client_id = 'qa-client') || ' '
    || (select learned->>'artists' from public.taste_profiles where client_id = 'qa-client')$$,
  '0 {}'
);
select qa.scalar_is(
  'recs server: saves a Dig 👍 in its gig, apart from What''s Next''s reactions',
  $$select public.recs_record_reaction('qa-client', 'dig', '00000000-0000-4000-8000-0000000000aa', 'qa-track', '{fire,keep}', '{}',
      '{"reaction": "keep", "track_key": "t::a", "title": "T", "artist": "A", "track": {}}', null, null, null)::text$$,
  'true'
);
select qa.scalar_is(
  'recs server: …as a dig row in that gig',
  $$select string_agg(context || ':' || reaction || ':' || coalesce(gig_id::text, '-'), ',')
      from public.track_reactions where client_id = 'qa-client'$$,
  'dig:keep:00000000-0000-4000-8000-0000000000aa'
);
select qa.scalar_is(
  'recs server: a Dig 🔥 worked out before that 👍 saves nothing',
  $$select public.recs_record_reaction('qa-client', 'dig', '00000000-0000-4000-8000-0000000000aa', 'qa-track', '{fire,keep}', '{}',
      '{"reaction": "fire", "track_key": "t::a", "title": "T", "artist": "A", "track": {}}', null, null, null)::text$$,
  'false'
);

reset role;

-- ─── 3. Visitors (anon, authenticated) see and change nothing ───────────────

set role anon;

-- Server-only tables: the API roles have no privileges on them at all (grants in
-- 20261210040000_data_api_grants.sql and 20261210070000_recs_golden_grants.sql;
-- bootstrap.sql gives new tables no default grants, as Supabase does now).
select qa.denied('recs anon: reads no golden seeds', $$select * from public.recs_golden_seeds$$);
select qa.denied('recs anon: reads no ratings', $$select * from public.recs_golden_ratings$$);
select qa.denied('recs anon: reads no runs', $$select * from public.recs_golden_runs$$);
select qa.denied('recs anon: reads no AI usage', $$select * from public.recs_ai_usage$$);
select qa.denied(
  'recs anon: can''t rate a pick',
  $$insert into public.recs_golden_ratings (seed_id, pick_key, pick_name, pick_artist, rating)
    values ('qa-seed', 'x|y', 'X', 'Y', 1)$$
);
select qa.denied(
  'recs anon: can''t record a score',
  $$insert into public.recs_golden_runs (engine, score, liked, disliked, unrated, seeds) values ('qa', 1, 1, 0, 0, 1)$$
);
select qa.denied('recs anon: can''t delete ratings', $$delete from public.recs_golden_ratings$$);
select qa.denied('recs anon: can''t take an AI run', $$select public.recs_ai_take_run('qa-scope', 100)$$);
select qa.denied(
  'recs anon: can''t save a reaction through the server''s function',
  $$select public.recs_record_reaction('qa-client', 'recs', null, 'x', '{fire,ice}', '{}', null, null, null, null)$$
);

reset role;
set role authenticated;

select qa.denied('recs authenticated: reads no ratings', $$select * from public.recs_golden_ratings$$);
select qa.denied(
  'recs authenticated: can''t rate a pick',
  $$insert into public.recs_golden_ratings (seed_id, pick_key, pick_name, pick_artist, rating)
    values ('qa-seed', 'x|y', 'X', 'Y', 1)$$
);

reset role;

-- ─── 4. Constraints ─────────────────────────────────────────────────────────

do $$
begin
  insert into public.recs_golden_ratings (seed_id, pick_key, pick_name, pick_artist, rating)
  values ('qa-seed', 'zero|rating', 'Zero', 'Rating', 0);
  perform qa.ok('recs constraint: rejects a 0 rating', false, 'insert succeeded');
exception when check_violation then
  perform qa.ok('recs constraint: rejects a 0 rating', true);
end
$$;
do $$
begin
  insert into public.recs_golden_runs (engine, score, liked, disliked, unrated, seeds) values ('qa', 1.5, 1, 0, 0, 1);
  perform qa.ok('recs constraint: rejects a score above 1', false, 'insert succeeded');
exception when check_violation then
  perform qa.ok('recs constraint: rejects a score above 1', true);
end
$$;

delete from public.recs_golden_ratings where seed_id = 'qa-seed';
delete from public.recs_golden_runs where engine = 'qa';
delete from public.recs_ai_usage where scope = 'qa-scope';
delete from public.track_reactions where client_id = 'qa-client';
delete from public.gigs where client_id = 'qa-client';
delete from public.taste_profiles where client_id = 'qa-client';
