-- Assertions for 20261209090000_backup_restore_replace.sql: a replace restore
-- is one transaction and keeps what hangs off gigs that come back. Run by
-- qa/db/test-migrations.sh after assertions.sql (helpers from snapshot.sql).
-- Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- Visitor R: a gig at a venue, published on the feed, with a tracklist link and a pool track.
insert into public.venues (id, client_id, name) values ('a7000000-0000-4000-8000-000000000001', 'a7a7a7a7-0000-4000-8000-000000000001', 'The Blue Light');
insert into public.gigs (id, client_id, name, venue_id) values
  ('a7000000-0000-4000-8000-000000000002', 'a7a7a7a7-0000-4000-8000-000000000001', 'Blue Light Friday', 'a7000000-0000-4000-8000-000000000001'),
  ('a7000000-0000-4000-8000-000000000003', 'a7a7a7a7-0000-4000-8000-000000000001', 'Gone after restore', null);
insert into public.gig_publications (gig_id, client_id, venue) values ('a7000000-0000-4000-8000-000000000002', 'a7a7a7a7-0000-4000-8000-000000000001', 'The Blue Light, SF');
insert into public.share_tokens (token, client_id, gig_id, scope) values
  ('restore-keeps-this-link-0123456789', 'a7a7a7a7-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000002', 'tracklist'),
  ('restore-drops-this-link-0123456789', 'a7a7a7a7-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000003', 'pool');
insert into public.gig_pool_tracks (client_id, gig_id, position, title, artist)
  values ('a7a7a7a7-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000002', 0, 'Old', 'Track');
-- Another visitor, untouched by R's restore.
insert into public.gigs (client_id, name) values ('a8a8a8a8-0000-4000-8000-000000000002', 'Someone else');

-- 1. A bad row (null brief) rolls the whole restore back.
do $$
begin
  perform public.restore_backup_replace('a7a7a7a7-0000-4000-8000-000000000001',
    '{"gigs": [{"id": "a7000000-0000-4000-8000-000000000002", "name": "New name", "brief": null}], "gig_pool_tracks": []}');
exception when others then null;
end $$;
select qa.ok('backup replace: a refused row rolls everything back (gigs, pool and links as they were)',
  (select count(*) from public.gigs where client_id = 'a7a7a7a7-0000-4000-8000-000000000001') = 2
  and (select name from public.gigs where id = 'a7000000-0000-4000-8000-000000000002') = 'Blue Light Friday'
  and (select count(*) from public.gig_pool_tracks where client_id = 'a7a7a7a7-0000-4000-8000-000000000001') = 1
  and (select count(*) from public.gig_publications where client_id = 'a7a7a7a7-0000-4000-8000-000000000001') = 1, '');

-- 2. A good file: one gig back (same id), the other gone, no pool tracks. client_id in the file is ignored.
select public.restore_backup_replace('a7a7a7a7-0000-4000-8000-000000000001',
  '{"gigs": [{"id": "a7000000-0000-4000-8000-000000000002", "client_id": "a8a8a8a8-0000-4000-8000-000000000002", "name": "Blue Light Friday (restored)"}], "gig_pool_tracks": []}');
select qa.ok('backup replace: the file''s rows replace the visitor''s, under the visitor''s id',
  (select array_agg(name) from public.gigs where client_id = 'a7a7a7a7-0000-4000-8000-000000000001') = array['Blue Light Friday (restored)']
  and (select count(*) from public.gig_pool_tracks where client_id = 'a7a7a7a7-0000-4000-8000-000000000001') = 0
  and (select count(*) from public.gigs where client_id = 'a8a8a8a8-0000-4000-8000-000000000002') = 1, '');
select qa.ok('backup replace: the returning gig keeps its feed publication, its link and its venue',
  (select venue from public.gig_publications where gig_id = 'a7000000-0000-4000-8000-000000000002') = 'The Blue Light, SF'
  and exists (select 1 from public.share_tokens where token = 'restore-keeps-this-link-0123456789')
  and (select venue_id from public.gigs where id = 'a7000000-0000-4000-8000-000000000002') = 'a7000000-0000-4000-8000-000000000001', '');
select qa.ok('backup replace: links of a gig that didn''t come back are gone',
  not exists (select 1 from public.share_tokens where token = 'restore-drops-this-link-0123456789'), '');

-- 3. Set tracks may only point at the visitor's own restored sets.
insert into public.setlists (id, name, client_id) values ('a8000000-0000-4000-8000-000000000009', 'Theirs', 'a8a8a8a8-0000-4000-8000-000000000002');
do $$
begin
  perform public.restore_backup_replace('a7a7a7a7-0000-4000-8000-000000000001',
    '{"setlists": [], "setlist_tracks": [{"setlist_id": "a8000000-0000-4000-8000-000000000009", "spotify_id": "x", "position": 1}]}');
  perform qa.ok('backup replace: refuses set tracks pointing at another visitor''s set', false, 'accepted');
exception when others then
  perform qa.ok('backup replace: refuses set tracks pointing at another visitor''s set', sqlstate = '23503', sqlstate);
end $$;

-- 4. Unknown tables are refused; anon and authenticated can't call it.
do $$
begin
  perform public.restore_backup_replace('a7a7a7a7-0000-4000-8000-000000000001', '{"sf7x7_guard": []}');
  perform qa.ok('backup replace: refuses a table outside the backup', false, 'accepted');
exception when others then
  perform qa.ok('backup replace: refuses a table outside the backup', sqlstate = '22023', sqlstate);
end $$;
select qa.ok('backup replace: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.restore_backup_replace(text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.restore_backup_replace(text, jsonb)', 'execute'), '');
