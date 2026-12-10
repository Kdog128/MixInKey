-- Assertions for 20261209160000_thaw_track.sql: a thaw deletes the track's
-- Dig ice reactions and sets the taste scores in one transaction, and refuses
-- a stale plan. Run by qa/db/test-migrations.sh after assertions.sql (helpers
-- from snapshot.sql). Uses its own visitor id.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.taste_profiles (client_id, learned) values
  ('a2a2a2a2-0000-4000-8000-000000000001', '{"artists": {"big room bro": -3, "kept": 2}, "styles": {"big room": -3}, "notes": [], "reset_at": "2026-12-01T00:00:00Z"}');
insert into public.track_reactions (id, client_id, context, reaction, spotify_id, title, artist, created_at) values
  ('a2000000-0000-4000-8000-000000000001', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro', '2026-12-02 10:00+00'),
  ('a2000000-0000-4000-8000-000000000002', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro', '2026-12-02 10:01+00');

-- 1. A score the profile can't take (not a number) rolls the deletion back.
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001',
    array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002']::uuid[],
    '2026-12-01T00:00:00Z', '2026-12-02 10:01+00', '{"artists": {"big room bro": "zero"}}');
  perform qa.ok('thaw track: a failed score update keeps the ice reactions', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: a failed score update keeps the ice reactions',
    (select count(*) from public.track_reactions where spotify_id = 'sp-drop' and client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = 2, sqlstate);
end $$;

-- 2. A plan read before a Reset is refused (40001) and changes nothing.
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001',
    array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002']::uuid[],
    null, '2026-12-02 10:01+00', '{"artists": {"big room bro": 0}}');
  perform qa.ok('thaw track: refuses a plan read before the last Reset', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: refuses a plan read before the last Reset',
    sqlstate = '40001' and (select count(*) from public.track_reactions where spotify_id = 'sp-drop') = 2, sqlstate);
end $$;

-- 3. A reaction newer than the plan is refused too.
insert into public.track_reactions (client_id, context, reaction, spotify_id, title, artist, created_at) values
  ('a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'fire', 'sp-new', 'New', 'Big Room Bro', '2026-12-02 11:00+00');
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001',
    array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002']::uuid[],
    '2026-12-01T00:00:00Z', '2026-12-02 10:01+00', '{"artists": {"big room bro": 0}}');
  perform qa.ok('thaw track: refuses a plan that missed a newer reaction', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: refuses a plan that missed a newer reaction', sqlstate = '40001', sqlstate);
end $$;

-- 4. A current plan: both ice rows go and only the given scores change.
-- (Checked in a separate statement: one statement's subqueries don't see the function's own writes.)
create temp table thaw_result as
  select public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001',
    array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002']::uuid[],
    '2026-12-01T00:00:00Z', '2026-12-02 11:00+00', '{"artists": {"big room bro": 1}, "styles": {"big room": 0}}') as n;
select qa.ok('thaw track: deletes the ice reactions and sets the scores together',
  (select n from thaw_result) = 2
  and not exists (select 1 from public.track_reactions where spotify_id = 'sp-drop')
  and (select learned -> 'artists' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '{"big room bro": 1, "kept": 2}'::jsonb
  and (select learned -> 'styles' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '{}'::jsonb, '');

select qa.ok('thaw track: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.thaw_track(text, uuid[], text, timestamptz, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.thaw_track(text, uuid[], text, timestamptz, jsonb)', 'execute'), '');
