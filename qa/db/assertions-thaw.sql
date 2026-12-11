-- Assertions for the graveyard's thaw (lib/graveyard/archive-store.ts
-- thawTrack) through recs_record_reaction (20261210020000): a gig's 🧊s
-- (context dig, kinds {ice}; a deleted gig's have gig_id null) go with the
-- learning in one transaction, and a stale read changes nothing. Run by
-- qa/db/test-migrations.sh after assertions.sql (helpers from snapshot.sql).
-- Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.gigs (id, client_id, name) values
  ('b4100000-0000-4000-8000-000000000001', 'b4b4b4b4-0000-4000-8000-000000000001', 'Thaw gig');
insert into public.taste_profiles (client_id, learned, updated_at) values
  ('b4b4b4b4-0000-4000-8000-000000000001', '{"artists": {"big room bro": -3}, "styles": {}, "notes": [], "listening": {"spotify": {"label": "Spotify"}}}', '2026-12-01 00:00+00');
insert into public.track_reactions (id, client_id, gig_id, context, reaction, spotify_id, title, artist) values
  ('b4000000-0000-4000-8000-000000000001', 'b4b4b4b4-0000-4000-8000-000000000001', null, 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro'),
  ('b4000000-0000-4000-8000-000000000002', 'b4b4b4b4-0000-4000-8000-000000000001', null, 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro'),
  ('b4000000-0000-4000-8000-000000000003', 'b4b4b4b4-0000-4000-8000-000000000001', 'b4100000-0000-4000-8000-000000000001', 'dig', 'ice', 'sp-drop', 'Drop', 'Big Room Bro');

set role service_role;

select qa.ok('thaw: a read that missed one of the deleted gig''s 🧊s changes nothing',
  public.recs_record_reaction('b4b4b4b4-0000-4000-8000-000000000001', 'dig', null, 'sp-drop', '{ice}',
    '{b4000000-0000-4000-8000-000000000001}', null, '{"artists": {"big room bro": -2}, "styles": {}, "notes": []}', '{"artists": {}, "styles": {}}', '2026-12-01 00:00+00') = false
  and (select count(*) from public.track_reactions where client_id = 'b4b4b4b4-0000-4000-8000-000000000001') = 3, '');

create temp table thawed as select public.recs_record_reaction('b4b4b4b4-0000-4000-8000-000000000001', 'dig', null, 'sp-drop', '{ice}',
  '{b4000000-0000-4000-8000-000000000001,b4000000-0000-4000-8000-000000000002}', null,
  '{"artists": {"big room bro": -1}, "styles": {}, "notes": [], "listening": {"spotify": {"label": "Spotify"}}}', '{"artists": {}, "styles": {}}',
  '2026-12-01 00:00+00') as ok;
select qa.ok('thaw: the deleted gig''s 🧊s and their learning go together; the other gig''s 🧊 stays',
  (select ok from thawed)
  and (select array_agg(id::text) from public.track_reactions where client_id = 'b4b4b4b4-0000-4000-8000-000000000001') = array['b4000000-0000-4000-8000-000000000003']
  and (select learned #>> '{artists,big room bro}' from public.taste_profiles where client_id = 'b4b4b4b4-0000-4000-8000-000000000001') = '-1', '');

select qa.ok('thaw: a taste read before that save is stale, so the next gig is worked out again',
  public.recs_record_reaction('b4b4b4b4-0000-4000-8000-000000000001', 'dig', 'b4100000-0000-4000-8000-000000000001', 'sp-drop', '{ice}',
    '{b4000000-0000-4000-8000-000000000003}', null, '{"artists": {"big room bro": -2}, "styles": {}, "notes": []}', '{"artists": {}, "styles": {}}', '2026-12-01 00:00+00') = false
  and exists (select 1 from public.track_reactions where id = 'b4000000-0000-4000-8000-000000000003'), '');

reset role;
