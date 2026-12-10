-- Assertions for 20261209140000_backup_restore_merge.sql: a merge restore adds
-- rows in one transaction and deletes nothing. Run by qa/db/test-migrations.sh
-- after assertions.sql (helpers from snapshot.sql). Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- Visitor M already has a gig and a taste profile.
insert into public.gigs (id, client_id, name) values ('a4000000-0000-4000-8000-000000000001', 'a4a4a4a4-0000-4000-8000-000000000001', 'Mine');
insert into public.taste_profiles (client_id, answers) values ('a4a4a4a4-0000-4000-8000-000000000001', '{"q1": "a"}');

-- 1. A refused child row (a set track with no position) rolls back its set too.
do $$
begin
  perform public.restore_backup_merge('a4a4a4a4-0000-4000-8000-000000000001',
    '{"setlists": [{"id": "a4000000-0000-4000-8000-000000000011", "name": "From the file"}],
      "setlist_tracks": [{"setlist_id": "a4000000-0000-4000-8000-000000000011", "spotify_id": "sp-1", "position": 0},
                         {"setlist_id": "a4000000-0000-4000-8000-000000000011", "spotify_id": "sp-2", "position": null}]}');
  perform qa.ok('backup merge: a refused row rolls the whole merge back (no set without its tracks)', false, 'accepted');
exception when others then
  perform qa.ok('backup merge: a refused row rolls the whole merge back (no set without its tracks)',
    not exists (select 1 from public.setlists where id = 'a4000000-0000-4000-8000-000000000011'), sqlstate);
end $$;

-- 2. The same file, fixed: the set comes with both tracks, the visitor's gig stays, client_id in the file is ignored.
select public.restore_backup_merge('a4a4a4a4-0000-4000-8000-000000000001',
  '{"gigs": [{"id": "a4000000-0000-4000-8000-000000000002", "client_id": "a3a3a3a3-0000-4000-8000-000000000003", "name": "From the file"}],
    "setlists": [{"id": "a4000000-0000-4000-8000-000000000011", "name": "From the file"}],
    "setlist_tracks": [{"setlist_id": "a4000000-0000-4000-8000-000000000011", "spotify_id": "sp-1", "position": 0},
                       {"setlist_id": "a4000000-0000-4000-8000-000000000011", "spotify_id": "sp-2", "position": 1}],
    "taste_profiles": [{"answers": {"q1": "a", "q2": "b"}, "learned": {"artists": {"x": 1}, "styles": {}, "notes": []}}]}');
select qa.ok('backup merge: adds the file''s rows under the visitor''s id and keeps theirs',
  (select string_agg(name, ', ' order by name) from public.gigs where client_id = 'a4a4a4a4-0000-4000-8000-000000000001') = 'From the file, Mine'
  and (select count(*) from public.setlist_tracks where setlist_id = 'a4000000-0000-4000-8000-000000000011') = 2, '');
select qa.ok('backup merge: the taste profile is updated in place (the app sends the merged one)',
  (select answers ->> 'q2' from public.taste_profiles where client_id = 'a4a4a4a4-0000-4000-8000-000000000001') = 'b'
  and (select learned #>> '{artists,x}' from public.taste_profiles where client_id = 'a4a4a4a4-0000-4000-8000-000000000001') = '1', '');

-- 3. Set tracks may only point at the visitor's own sets.
insert into public.setlists (id, name, client_id) values ('a4000000-0000-4000-8000-000000000099', 'Theirs', 'a3a3a3a3-0000-4000-8000-000000000003');
do $$
begin
  perform public.restore_backup_merge('a4a4a4a4-0000-4000-8000-000000000001',
    '{"setlist_tracks": [{"setlist_id": "a4000000-0000-4000-8000-000000000099", "spotify_id": "x", "position": 1}]}');
  perform qa.ok('backup merge: refuses set tracks pointing at another visitor''s set', false, 'accepted');
exception when others then
  perform qa.ok('backup merge: refuses set tracks pointing at another visitor''s set', sqlstate = '23503', sqlstate);
end $$;

select qa.ok('backup merge: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.restore_backup_merge(text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.restore_backup_merge(text, jsonb)', 'execute'), '');
