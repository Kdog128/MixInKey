-- Assertions for the recommendation engine's server-only tables
-- (20261209010000_playlist_scan_cache.sql, 20261209030000_recs_research.sql,
-- 20261210010000_recs_golden.sql, 20261210020000_recs_reaction_locks.sql). Run by qa/db/test-migrations.sh after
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
  count(*) = 8 and bool_and(c.relrowsecurity) and not bool_or(exists (
    select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
  )),
  string_agg(format('%s rls=%s', c.relname, c.relrowsecurity), '; ')
)
  from pg_class c
 where c.relnamespace = 'public'::regnamespace
   and c.relname in ('playlist_scan_cache', 'dj_sets', 'recs_research_cache', 'recs_ai_usage',
                     'recs_golden_seeds', 'recs_golden_ratings', 'recs_golden_runs', 'recs_reaction_locks')
   and c.relkind = 'r';

select qa.ok(
  'recs structure: recs_ai_take_run runs for the server only',
  has_function_privilege('service_role', 'public.recs_ai_take_run(text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.recs_ai_take_run(text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.recs_ai_take_run(text, integer)', 'execute')
);

-- ─── 2. The server (service_role) reads and writes ──────────────────────────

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
select qa.succeeds(
  'recs server: takes a reaction lease',
  $$insert into public.recs_reaction_locks (client_id, spotify_id, token, expires_at)
    values ('qa-client', 'qa-track', gen_random_uuid(), now() + interval '5 seconds')$$
);

reset role;

-- ─── 3. Visitors (anon, authenticated) see and change nothing ───────────────

set role anon;

select qa.row_count('recs anon: reads no golden seeds', $$select * from public.recs_golden_seeds$$, 0);
select qa.row_count('recs anon: reads no ratings', $$select * from public.recs_golden_ratings$$, 0);
select qa.row_count('recs anon: reads no runs', $$select * from public.recs_golden_runs$$, 0);
select qa.row_count('recs anon: reads no AI usage', $$select * from public.recs_ai_usage$$, 0);
select qa.denied(
  'recs anon: can''t rate a pick',
  $$insert into public.recs_golden_ratings (seed_id, pick_key, pick_name, pick_artist, rating)
    values ('qa-seed', 'x|y', 'X', 'Y', 1)$$
);
select qa.denied(
  'recs anon: can''t record a score',
  $$insert into public.recs_golden_runs (engine, score, liked, disliked, unrated, seeds) values ('qa', 1, 1, 0, 0, 1)$$
);
select qa.row_count('recs anon: deleting ratings changes 0 rows', $$delete from public.recs_golden_ratings$$, 0);
select qa.denied('recs anon: can''t take an AI run', $$select public.recs_ai_take_run('qa-scope', 100)$$);
select qa.row_count('recs anon: reads no reaction leases', $$select * from public.recs_reaction_locks$$, 0);
select qa.denied(
  'recs anon: can''t take a reaction lease',
  $$insert into public.recs_reaction_locks (client_id, spotify_id, token, expires_at)
    values ('qa-client', 'other', gen_random_uuid(), now())$$
);

reset role;
set role authenticated;

select qa.row_count('recs authenticated: reads no ratings', $$select * from public.recs_golden_ratings$$, 0);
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

do $$
begin
  insert into public.recs_reaction_locks (client_id, spotify_id, token, expires_at)
  values ('qa-client', 'qa-track', gen_random_uuid(), now() + interval '5 seconds');
  perform qa.ok('recs constraint: one reaction lease per visitor and track', false, 'insert succeeded');
exception when unique_violation then
  perform qa.ok('recs constraint: one reaction lease per visitor and track', true);
end
$$;

delete from public.recs_golden_ratings where seed_id = 'qa-seed';
delete from public.recs_golden_runs where engine = 'qa';
delete from public.recs_ai_usage where scope = 'qa-scope';
delete from public.recs_reaction_locks where client_id = 'qa-client';
