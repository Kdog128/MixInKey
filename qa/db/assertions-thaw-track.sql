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
  ('a2000000-0000-4000-8000-000000000002', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro', '2026-12-02 10:01+00'),
  ('a2000000-0000-4000-8000-000000000003', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-other', 'Other', 'Big Room Bro', '2026-12-02 10:02+00'),
  -- Before the Reset: not part of any snapshot.
  ('a2000000-0000-4000-8000-000000000009', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-old', 'Old', 'Big Room Bro', '2026-11-30 10:00+00');

-- The plan for sp-drop: thaw rows 1 and 2, scores replayed from rows 1, 2 and 3.
create temp table thaw_plan as select
  array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002']::uuid[] as ids,
  array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000003']::uuid[] as snapshot;

-- 1. A score the profile can't take (not a number) rolls the deletion back.
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), '2026-12-01T00:00:00Z', (select snapshot from thaw_plan),
    '{"artists": {"big room bro": "zero"}}');
  perform qa.ok('thaw track: a failed score update keeps the ice reactions', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: a failed score update keeps the ice reactions',
    (select count(*) from public.track_reactions where spotify_id = 'sp-drop' and client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = 2, sqlstate);
end $$;

-- 2. A plan read before a Reset is refused (40001) and changes nothing.
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), null, (select snapshot from thaw_plan), '{"artists": {"big room bro": 0}}');
  perform qa.ok('thaw track: refuses a plan read before the last Reset', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: refuses a plan read before the last Reset',
    sqlstate = '40001' and (select count(*) from public.track_reactions where spotify_id = 'sp-drop') = 2, sqlstate);
end $$;

-- 3. A plan that missed a reaction removed since (another thaw took row 3) is refused.
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001',
    array['a2000000-0000-4000-8000-000000000003']::uuid[], '2026-12-01T00:00:00Z', (select snapshot from thaw_plan), '{"artists": {"big room bro": -2}}');
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), '2026-12-01T00:00:00Z', (select snapshot from thaw_plan),
    '{"artists": {"big room bro": -1}}');
  perform qa.ok('thaw track: refuses a plan whose replayed reactions another thaw removed', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: refuses a plan whose replayed reactions another thaw removed', sqlstate = '40001', sqlstate);
end $$;

-- 4. A plan that missed a newer reaction is refused too.
insert into public.track_reactions (id, client_id, context, reaction, spotify_id, title, artist, created_at) values
  ('a2000000-0000-4000-8000-000000000004', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'fire', 'sp-new', 'New', 'Big Room Bro', '2026-12-02 11:00+00');
do $$
begin
  perform public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), '2026-12-01T00:00:00Z', (select snapshot from thaw_plan),
    '{"artists": {"big room bro": 0}}');
  perform qa.ok('thaw track: refuses a plan that missed a newer reaction', false, 'accepted');
exception when others then
  perform qa.ok('thaw track: refuses a plan that missed a newer reaction', sqlstate = '40001', sqlstate);
end $$;

-- 5. A current plan: both ice rows go and only the given scores change.
-- (Checked in a separate statement: one statement's subqueries don't see the function's own writes.)
create temp table thaw_result as
  select public.thaw_track('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), '2026-12-01T00:00:00Z',
    (select snapshot || array['a2000000-0000-4000-8000-000000000004']::uuid[] from thaw_plan),
    '{"artists": {"big room bro": 1}, "styles": {"big room": 0}}') as n;
select qa.ok('thaw track: deletes the ice reactions and sets the scores together',
  (select n from thaw_result) = 2
  and not exists (select 1 from public.track_reactions where spotify_id = 'sp-drop')
  and (select learned -> 'artists' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '{"big room bro": 1, "kept": 2}'::jsonb
  and (select learned -> 'styles' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '{}'::jsonb, '');

select qa.ok('thaw track: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.thaw_track(text, uuid[], text, uuid[], jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.thaw_track(text, uuid[], text, uuid[], jsonb)', 'execute'), '');
select qa.ok('thaw track: the earlier draft''s signature is gone',
  to_regprocedure('public.thaw_track(text, uuid[], text, timestamptz, jsonb)') is null, '');
