-- Assertions for 20261209130000_backup_restore_venues.sql: a replace restore
-- takes the file's venues and each gig's link to one; a file without venues
-- leaves the visitor's venues and gig links alone. Run by
-- qa/db/test-migrations.sh after assertions.sql (helpers from snapshot.sql).
-- Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- Visitor V: a seeded residency, a custom venue and a gig at each.
insert into public.venues (id, client_id, name, seed_key, residency) values
  ('a6000000-0000-4000-8000-000000000001', 'a6a6a6a6-0000-4000-8000-000000000001', 'The Blue Light', 'the-blue-light', true),
  ('a6000000-0000-4000-8000-000000000002', 'a6a6a6a6-0000-4000-8000-000000000001', 'Old Loft', null, false);
insert into public.gigs (id, client_id, name, venue_id) values
  ('a6000000-0000-4000-8000-000000000011', 'a6a6a6a6-0000-4000-8000-000000000001', 'Thursday', 'a6000000-0000-4000-8000-000000000001'),
  ('a6000000-0000-4000-8000-000000000012', 'a6a6a6a6-0000-4000-8000-000000000001', 'Loft night', 'a6000000-0000-4000-8000-000000000002');

-- A mashup idea on the Thursday gig (cascades with it, so the restore must put it back).
insert into public.mashup_ideas (client_id, gig_id, instrumental, vocal, note) values
  ('a6a6a6a6-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000011', '{"title": "Beat"}', '{"title": "Hook"}', 'kept idea');

-- 1. A file without venues (made before they were backed up): the venues and both links stay.
select public.restore_backup_replace('a6a6a6a6-0000-4000-8000-000000000001',
  '{"gigs": [{"id": "a6000000-0000-4000-8000-000000000011", "name": "Thursday"}, {"id": "a6000000-0000-4000-8000-000000000012", "name": "Loft night"}]}');
select qa.ok('backup venues: a file without venues keeps the visitor''s venues and each returning gig''s link',
  (select count(*) from public.venues where client_id = 'a6a6a6a6-0000-4000-8000-000000000001') = 2
  and (select venue_id from public.gigs where id = 'a6000000-0000-4000-8000-000000000011') = 'a6000000-0000-4000-8000-000000000001'
  and (select venue_id from public.gigs where id = 'a6000000-0000-4000-8000-000000000012') = 'a6000000-0000-4000-8000-000000000002', '');

select qa.ok('backup venues: a returning gig keeps its mashup ideas',
  (select note from public.mashup_ideas where gig_id = 'a6000000-0000-4000-8000-000000000011') = 'kept idea', '');

-- 2. A file with venues (another device's ids): its venues replace the visitor's, and gigs point where the file says.
select public.restore_backup_replace('a6a6a6a6-0000-4000-8000-000000000001',
  '{"venues": [
      {"id": "a6000000-0000-4000-8000-000000000021", "name": "The Blue Light", "seed_key": "the-blue-light", "residency": true, "profile": {"genres": ["house"]}},
      {"id": "a6000000-0000-4000-8000-000000000022", "name": "Warehouse 9", "city": "Oakland"}],
    "gigs": [
      {"id": "a6000000-0000-4000-8000-000000000011", "name": "Thursday", "venue_id": "a6000000-0000-4000-8000-000000000021"},
      {"id": "a6000000-0000-4000-8000-000000000012", "name": "Loft night", "venue_id": null}]}');
select qa.ok('backup venues: the file''s venues replace the visitor''s (same seeded residency, no clash)',
  (select string_agg(name, ', ' order by name) from public.venues where client_id = 'a6a6a6a6-0000-4000-8000-000000000001') = 'The Blue Light, Warehouse 9'
  and (select profile #>> '{genres,0}' from public.venues where id = 'a6000000-0000-4000-8000-000000000021') = 'house', '');
select qa.ok('backup venues: each gig''s venue is the file''s (a gig without one stays without)',
  (select venue_id from public.gigs where id = 'a6000000-0000-4000-8000-000000000011') = 'a6000000-0000-4000-8000-000000000021'
  and (select venue_id from public.gigs where id = 'a6000000-0000-4000-8000-000000000012') is null, '');

select qa.ok('backup venues: a column one row leaves out takes its default even when another row has it (residency, profile)',
  (select residency from public.venues where id = 'a6000000-0000-4000-8000-000000000022') = false
  and (select profile from public.venues where id = 'a6000000-0000-4000-8000-000000000022') = '{}'::jsonb, '');

-- 3. A gig can't be pointed at another visitor's venue through the file.
insert into public.venues (id, client_id, name) values ('a6000000-0000-4000-8000-000000000031', 'a5a5a5a5-0000-4000-8000-000000000005', 'Theirs');
do $$
begin
  perform public.restore_backup_replace('a6a6a6a6-0000-4000-8000-000000000001',
    '{"venues": [], "gigs": [{"id": "a6000000-0000-4000-8000-000000000011", "name": "Thursday", "venue_id": "a6000000-0000-4000-8000-000000000031"}]}');
  perform qa.ok('backup venues: refuses a gig pointing at another visitor''s venue, and changes nothing', false, 'accepted');
exception when others then
  perform qa.ok('backup venues: refuses a gig pointing at another visitor''s venue, and changes nothing',
    (select count(*) from public.venues where client_id = 'a6a6a6a6-0000-4000-8000-000000000001') = 2, sqlstate);
end $$;
