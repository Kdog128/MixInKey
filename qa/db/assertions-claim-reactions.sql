-- Assertions for claim_client_data (20261209150000): a merge that keeps the
-- account's taste profile moves the device's 🔥/🧊 as learned under no
-- profile (track.taste_reset_at = the epoch), so taking one back under the
-- account's profile changes nothing it never learned; when the device's
-- profile moves too, its reactions keep their marks. Run by
-- qa/db/test-migrations.sh after assertions.sql (helpers from snapshot.sql).
-- Uses its own users and visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into auth.users (id, email) values
  ('b6b6b6b6-0000-4000-8000-000000000001', 'reactions-1@example.com'),
  ('b6b6b6b6-0000-4000-8000-000000000002', 'reactions-2@example.com');

-- Account 1 has a taste profile; its device D1 has its own, and a 🔥, a 🧊 and a 👍.
insert into public.taste_profiles (client_id, learned) values
  ('b6b6b6b6-1111-4000-8000-000000000001', '{"artists": {"kept": 2}, "styles": {}, "notes": []}'),
  ('b6b6b6b6-2222-4000-8000-000000000001', '{"artists": {"device artist": 1}, "styles": {}, "notes": []}');
insert into public.track_reactions (client_id, context, reaction, spotify_id, title, artist, track) values
  ('b6b6b6b6-2222-4000-8000-000000000001', 'dig', 'fire', 'sp-b6-1', 'One', 'Device Artist', '{"genres": ["house"], "taste_reset_at": null}'),
  ('b6b6b6b6-2222-4000-8000-000000000001', 'recs', 'ice', 'sp-b6-2', 'Two', 'Device Artist', '{}'),
  ('b6b6b6b6-2222-4000-8000-000000000001', 'dig', 'keep', 'sp-b6-3', 'Three', 'Device Artist', '{}');
-- Account 2 has no taste profile; its device D2's profile and 🔥 move together.
insert into public.taste_profiles (client_id, learned, learned_reset_at) values
  ('b6b6b6b6-2222-4000-8000-000000000002', '{"artists": {"device artist": 1}, "styles": {}, "notes": []}', '2026-12-05 00:00+00');
insert into public.track_reactions (client_id, context, reaction, spotify_id, title, artist, track) values
  ('b6b6b6b6-2222-4000-8000-000000000002', 'dig', 'fire', 'sp-b6-4', 'Four', 'Device Artist', '{"taste_reset_at": "2026-12-05T00:00:00.000Z"}');

select public.claim_client_data('b6b6b6b6-0000-4000-8000-000000000001', 'b6b6b6b6-1111-4000-8000-000000000001');
select public.claim_client_data('b6b6b6b6-0000-4000-8000-000000000001', 'b6b6b6b6-2222-4000-8000-000000000001', 'merge');
select qa.ok('claim merge: the account keeps its profile; the device''s 🔥/🧊 move as learned under no profile',
  (select array_agg(reaction || ':' || coalesce(track ->> 'taste_reset_at', '-') order by spotify_id) from public.track_reactions
    where client_id = 'b6b6b6b6-1111-4000-8000-000000000001')
    = array['fire:1970-01-01T00:00:00.000Z', 'ice:1970-01-01T00:00:00.000Z', 'keep:-']
  and (select track -> 'genres' from public.track_reactions where spotify_id = 'sp-b6-1') = '["house"]'::jsonb
  and (select learned -> 'artists' from public.taste_profiles where client_id = 'b6b6b6b6-1111-4000-8000-000000000001') = '{"kept": 2}'::jsonb, '');

select public.claim_client_data('b6b6b6b6-0000-4000-8000-000000000002', 'b6b6b6b6-1111-4000-8000-000000000002');
select public.claim_client_data('b6b6b6b6-0000-4000-8000-000000000002', 'b6b6b6b6-2222-4000-8000-000000000002', 'merge');
select qa.ok('claim merge: when the device''s profile moves, its 🔥/🧊 keep the generation they were learned under',
  (select track ->> 'taste_reset_at' from public.track_reactions where spotify_id = 'sp-b6-4') = '2026-12-05T00:00:00.000Z'
  and (select learned_reset_at from public.taste_profiles where client_id = 'b6b6b6b6-1111-4000-8000-000000000002') = '2026-12-05 00:00+00', '');
