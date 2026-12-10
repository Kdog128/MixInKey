-- Assertions for 20261209160000_change_dig_reactions.sql (as replaced by 20261209180000): Dig reactions and
-- the learned scores change together, in one transaction, and a stale plan is
-- refused. Run by qa/db/test-migrations.sh after assertions.sql (helpers from
-- snapshot.sql). Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.gigs (id, client_id, name) values
  ('a2100000-0000-4000-8000-000000000001', 'a2a2a2a2-0000-4000-8000-000000000001', 'Reaction gig'),
  ('a2100000-0000-4000-8000-000000000002', 'a3a3a3a3-0000-4000-8000-000000000003', 'Someone else''s');
insert into public.taste_profiles (client_id, learned) values
  ('a2a2a2a2-0000-4000-8000-000000000001', '{"artists": {"big room bro": -3, "kept": 2}, "styles": {"big room": -3}, "notes": ["old"], "reset_at": "2026-12-01T00:00:00Z"}');
insert into public.track_reactions (id, client_id, context, reaction, spotify_id, title, artist, created_at) values
  ('a2000000-0000-4000-8000-000000000001', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro', '2026-12-02 10:00+00'),
  ('a2000000-0000-4000-8000-000000000002', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro', '2026-12-02 10:01+00'),
  ('a2000000-0000-4000-8000-000000000003', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-other', 'Other', 'Big Room Bro', '2026-12-02 10:02+00'),
  -- Before the Reset: not part of any snapshot.
  ('a2000000-0000-4000-8000-000000000009', 'a2a2a2a2-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-old', 'Old', 'Big Room Bro', '2026-11-30 10:00+00');

-- A thaw of sp-drop: remove rows 1 and 2, scores replayed from rows 1, 2 and 3.
create temp table thaw_plan as select
  array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002']::uuid[] as ids,
  array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000003']::uuid[] as snapshot;

-- 1. A score the profile can't take (not a number) rolls the deletion back.
do $$
begin
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), null, '2026-12-01T00:00:00Z', (select snapshot from thaw_plan),
    '{"artists": {"big room bro": "zero"}}');
  perform qa.ok('dig reactions: a failed score update keeps the reactions', false, 'accepted');
exception when others then
  perform qa.ok('dig reactions: a failed score update keeps the reactions',
    (select count(*) from public.track_reactions where spotify_id = 'sp-drop' and client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = 2, sqlstate);
end $$;

-- 2. A plan read before a Reset is refused (40001) and changes nothing.
do $$
begin
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), null, null, (select snapshot from thaw_plan), '{"artists": {"big room bro": 0}}');
  perform qa.ok('dig reactions: refuses a plan read before the last Reset', false, 'accepted');
exception when others then
  perform qa.ok('dig reactions: refuses a plan read before the last Reset',
    sqlstate = '40001' and (select count(*) from public.track_reactions where spotify_id = 'sp-drop') = 2, sqlstate);
end $$;

-- 3. A plan whose replayed reactions another change removed is refused.
do $$
begin
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001',
    array['a2000000-0000-4000-8000-000000000003']::uuid[], null, '2026-12-01T00:00:00Z', (select snapshot from thaw_plan), '{"artists": {"big room bro": -2}}');
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), null, '2026-12-01T00:00:00Z', (select snapshot from thaw_plan),
    '{"artists": {"big room bro": -1}}');
  perform qa.ok('dig reactions: refuses a plan whose replayed reactions another change removed', false, 'accepted');
exception when others then
  perform qa.ok('dig reactions: refuses a plan whose replayed reactions another change removed', sqlstate = '40001', sqlstate);
end $$;

-- 4. Adding a reaction: the row comes with the visitor's id and context dig, and the scores and notes change with it.
create temp table add_result as
  select public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', array[]::uuid[],
    '{"client_id": "someone-else", "context": "dig", "gig_id": "a2100000-0000-4000-8000-000000000001", "reaction": "ice", "spotify_id": "sp-new", "title": "New", "artist": "Big Room Bro", "track": {"genres": ["big room"]}}',
    '2026-12-01T00:00:00Z', (select snapshot from thaw_plan), '{"artists": {"big room bro": -4}}', '🧊 Less like Big Room Bro — New') as r;
select qa.ok('dig reactions: adds the reaction under the visitor''s id with its scores and notes',
  (select r ->> 'added_id' from add_result) is not null
  and (select client_id from public.track_reactions where spotify_id = 'sp-new') = 'a2a2a2a2-0000-4000-8000-000000000001'
  and (select learned #>> '{artists,big room bro}' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '-4'
  and (select learned -> 'notes' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '["🧊 Less like Big Room Bro — New", "old"]'::jsonb, '');

-- 5. A plan that missed that new reaction is refused (a thaw mid-reaction can't overwrite its penalty).
do $$
begin
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), null, '2026-12-01T00:00:00Z', (select snapshot from thaw_plan),
    '{"artists": {"big room bro": 0}}');
  perform qa.ok('dig reactions: refuses a plan that missed a reaction added since', false, 'accepted');
exception when others then
  perform qa.ok('dig reactions: refuses a plan that missed a reaction added since', sqlstate = '40001', sqlstate);
end $$;

-- 6. A current plan: both ice rows go and only the given scores change.
-- (Checked in a separate statement: one statement's subqueries don't see the function's own writes.)
create temp table thaw_result as
  select public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', (select ids from thaw_plan), null, '2026-12-01T00:00:00Z',
    (select snapshot || array[(select (r ->> 'added_id')::uuid from add_result)] from thaw_plan),
    '{"artists": {"big room bro": -2}, "styles": {"big room": 0}}') as r;
select qa.ok('dig reactions: a thaw deletes the ice reactions and sets the scores together',
  (select (r ->> 'removed')::int from thaw_result) = 2
  and not exists (select 1 from public.track_reactions where spotify_id = 'sp-drop')
  and (select learned -> 'artists' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '{"big room bro": -2, "kept": 2}'::jsonb
  and (select learned -> 'styles' from public.taste_profiles where client_id = 'a2a2a2a2-0000-4000-8000-000000000001') = '{}'::jsonb, '');

-- 7. Another visitor's gig is refused.
do $$
begin
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', array[]::uuid[],
    '{"gig_id": "a2100000-0000-4000-8000-000000000002", "reaction": "fire", "spotify_id": "x", "title": "X", "artist": "Y"}',
    '2026-12-01T00:00:00Z', array[]::uuid[], '{}');
  perform qa.ok('dig reactions: refuses a reaction on another visitor''s gig', false, 'accepted');
exception when others then
  perform qa.ok('dig reactions: refuses a reaction on another visitor''s gig', sqlstate = '23503', sqlstate);
end $$;

select qa.ok('dig reactions: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb)', 'execute'), '');
select qa.ok('dig reactions: the 20261209160000 signature is replaced, not overloaded',
  to_regprocedure('public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb)') is null
  and to_regprocedure('public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer)') is null, '');

-- A second 🔥 on a track that got one since this change looked (its remove list is empty) is refused.
insert into public.track_reactions (id, client_id, gig_id, context, reaction, spotify_id, title, artist, created_at) values
  ('a2000000-0000-4000-8000-000000000011', 'a2a2a2a2-0000-4000-8000-000000000001', 'a2100000-0000-4000-8000-000000000001', 'dig', 'fire', 'sp-twice', 'Twice', 'Fire Artist', now());
do $$
begin
  perform public.change_dig_reactions('a2a2a2a2-0000-4000-8000-000000000001', array[]::uuid[],
    '{"gig_id": "a2100000-0000-4000-8000-000000000001", "reaction": "fire", "spotify_id": "sp-twice", "title": "Twice", "artist": "Fire Artist"}',
    '2026-12-01T00:00:00Z',
    (select array_agg(id) from public.track_reactions where client_id = 'a2a2a2a2-0000-4000-8000-000000000001' and context = 'dig' and reaction in ('fire', 'ice') and created_at > '2026-12-01'),
    '{"artists": {"fire artist": 2}}', null, 30,
    '{"spotify_id": "sp-twice", "gig_id": "a2100000-0000-4000-8000-000000000001", "reactions": ["fire", "keep"]}');
  perform qa.ok('dig reactions: refuses a change that misses a row it replaces (two fires on one track)', false, 'accepted');
exception when others then
  perform qa.ok('dig reactions: refuses a change that misses a row it replaces (two fires on one track)',
    sqlstate = '40001' and (select count(*) from public.track_reactions where spotify_id = 'sp-twice') = 1, sqlstate);
end $$;
select qa.ok('dig reactions: the earlier drafts'' thaw_track is gone',
  to_regprocedure('public.thaw_track(text, uuid[], text, timestamptz, jsonb)') is null
  and to_regprocedure('public.thaw_track(text, uuid[], text, uuid[], jsonb)') is null, '');
