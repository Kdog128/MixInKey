-- Assertions for Dig's one-statement reorder (20261210000000_dig_renumber.sql).
-- Run by qa/db/test-migrations.sh after assertions.sql, with the same helpers
-- (snapshot.sql). Uses its own gig, so it doesn't depend on the other files.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

select qa.ok('dig_renumber: service role only',
  has_function_privilege('service_role', 'public.dig_renumber(text, text, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.dig_renumber(text, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.dig_renumber(text, text, jsonb)', 'execute'));

insert into public.gigs (id, client_id, name) values
  ('d1700000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Renumber gig');
insert into public.gig_pool_tracks (id, client_id, gig_id, spotify_id, title, artist, position) values
  ('d1700000-0000-4000-8000-00000000000a', '11111111-1111-4111-8111-111111111111', 'd1700000-0000-4000-8000-000000000001', 'sp-a', 'a', 'Artist', 0),
  ('d1700000-0000-4000-8000-00000000000b', '11111111-1111-4111-8111-111111111111', 'd1700000-0000-4000-8000-000000000001', 'sp-b', 'b', 'Artist', 1),
  ('d1700000-0000-4000-8000-00000000000c', '11111111-1111-4111-8111-111111111111', 'd1700000-0000-4000-8000-000000000001', 'sp-c', 'c', 'Artist', 2);
insert into public.gig_bench_tracks (id, client_id, gig_id, spotify_id, title, artist, position) values
  ('d1700000-0000-4000-8000-0000000000b1', '11111111-1111-4111-8111-111111111111', 'd1700000-0000-4000-8000-000000000001', 'sp-x', 'x', 'Artist', 0),
  ('d1700000-0000-4000-8000-0000000000b2', '11111111-1111-4111-8111-111111111111', 'd1700000-0000-4000-8000-000000000001', 'sp-y', 'y', 'Artist', 1);

-- Read a, b, c; then b is locked and c removed before the reorder lands.
update public.gig_pool_tracks set locked = true where id = 'd1700000-0000-4000-8000-00000000000b';
delete from public.gig_pool_tracks where id = 'd1700000-0000-4000-8000-00000000000c';

set role service_role;
select qa.ok('dig_renumber: updates the rows that are still there',
  public.dig_renumber('gig_pool_tracks', '11111111-1111-4111-8111-111111111111', '[
    {"id": "d1700000-0000-4000-8000-00000000000c", "position": 0},
    {"id": "d1700000-0000-4000-8000-00000000000b", "position": 1},
    {"id": "d1700000-0000-4000-8000-00000000000a", "position": 2}]'::jsonb) = 2);
select qa.ok('dig_renumber: moves positions and keeps a lock saved meanwhile',
  coalesce(o = array['b:1:true', 'a:2:false'], false), o::text)
  from (select array_agg(format('%s:%s:%s', title, position, case when locked then 'true' else 'false' end) order by position) o
          from public.gig_pool_tracks where gig_id = 'd1700000-0000-4000-8000-000000000001') q;
select qa.ok('dig_renumber: a row removed meanwhile stays removed',
  not exists (select 1 from public.gig_pool_tracks where id = 'd1700000-0000-4000-8000-00000000000c'));
select qa.ok('dig_renumber: another visitor''s id changes nothing',
  public.dig_renumber('gig_pool_tracks', '22222222-2222-4222-8222-222222222222', '[
    {"id": "d1700000-0000-4000-8000-00000000000a", "position": 0}]'::jsonb) = 0
  and (select position from public.gig_pool_tracks where id = 'd1700000-0000-4000-8000-00000000000a') = 2);
select qa.ok('dig_renumber: the bench gets its ranking with the positions',
  public.dig_renumber('gig_bench_tracks', '11111111-1111-4111-8111-111111111111', '[
    {"id": "d1700000-0000-4000-8000-0000000000b2", "position": 0, "rank_score": 0.9, "rank_reason": "fits"},
    {"id": "d1700000-0000-4000-8000-0000000000b1", "position": 1, "rank_score": 0.2, "rank_reason": null}]'::jsonb) = 2);
select qa.ok('dig_renumber: bench positions and ranking as sent',
  coalesce(o = array['y:0:0.9:fits', 'x:1:0.2:-'], false), o::text)
  from (select array_agg(format('%s:%s:%s:%s', title, position, rank_score, coalesce(rank_reason, '-')) order by position) o
          from public.gig_bench_tracks where gig_id = 'd1700000-0000-4000-8000-000000000001') q;

do $$
begin
  perform public.dig_renumber('setlists', '11111111-1111-4111-8111-111111111111', '[]'::jsonb);
  perform qa.ok('dig_renumber: refuses other tables', false, 'statement succeeded');
exception
  when invalid_parameter_value then perform qa.ok('dig_renumber: refuses other tables', true, sqlstate);
end
$$;

reset role;
delete from public.gigs where id = 'd1700000-0000-4000-8000-000000000001';
