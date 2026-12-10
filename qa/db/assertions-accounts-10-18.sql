-- Assertions for 20261209080000_accounts_claim_phases_10_18.sql: an account
-- merge carries the phases 10–18 tables (mashup_ideas wherever its table
-- exists, so this file passes before and after Phase 16 lands). Run by qa/db/test-migrations.sh after
-- assertions.sql, with the same helpers (snapshot.sql), as postgres (the claim
-- functions are service-role only).

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- Account user U, its visitor C (claimed first) and device D (merged into it).
insert into auth.users (id, email) values ('a1800000-0000-4000-8000-000000000001', 'u18@example.test');
-- Account visitor C (claimed first) and device D (merged into it).
insert into public.gigs (id, client_id, name) values
  ('c1800000-0000-4000-8000-000000000001', 'c1800000-0000-4000-8000-0000000000cc', 'C gig'),
  ('d1800000-0000-4000-8000-000000000001', 'd1800000-0000-4000-8000-0000000000dd', 'D gig at the residency'),
  ('d1800000-0000-4000-8000-000000000002', 'd1800000-0000-4000-8000-0000000000dd', 'D gig at a warehouse');
insert into public.venues (id, client_id, name, seed_key, residency) values
  ('c1800000-0000-4000-8000-0000000000a1', 'c1800000-0000-4000-8000-0000000000cc', 'The Blue Light', 'the-blue-light', true),
  ('d1800000-0000-4000-8000-0000000000a1', 'd1800000-0000-4000-8000-0000000000dd', 'The Blue Light', 'the-blue-light', true),
  ('d1800000-0000-4000-8000-0000000000a2', 'd1800000-0000-4000-8000-0000000000dd', 'Warehouse 9', null, false);
update public.gigs set venue_id = 'd1800000-0000-4000-8000-0000000000a1' where id = 'd1800000-0000-4000-8000-000000000001';
update public.gigs set venue_id = 'd1800000-0000-4000-8000-0000000000a2' where id = 'd1800000-0000-4000-8000-000000000002';
insert into public.gig_feeds (client_id, token) values
  ('c1800000-0000-4000-8000-0000000000cc', 'feed-c18-0123456789abcdefgh'),
  ('d1800000-0000-4000-8000-0000000000dd', 'feed-d18-0123456789abcdefgh');
insert into public.gig_publications (gig_id, client_id, venue) values
  ('d1800000-0000-4000-8000-000000000001', 'd1800000-0000-4000-8000-0000000000dd', 'The Blue Light');
-- mashup_ideas (Phase 16) may not be on this branch yet; the claim covers it when it is.
do $$
begin
  if to_regclass('public.mashup_ideas') is not null then
    execute $sql$insert into public.mashup_ideas (client_id, gig_id, instrumental, vocal) values
      ('d1800000-0000-4000-8000-0000000000dd', 'd1800000-0000-4000-8000-000000000002', '{"title": "I"}', '{"title": "V"}')$sql$;
  end if;
end
$$;

select qa.ok('accounts 10–18: client_data_counts counts the feed, publications, venues (and ideas, where the table exists)',
  public.client_data_counts('d1800000-0000-4000-8000-0000000000dd') @> '{"gig_feeds": 1, "gig_publications": 1, "venues": 2}'
  and (to_regclass('public.mashup_ideas') is null) = not (public.client_data_counts('d1800000-0000-4000-8000-0000000000dd') ? 'mashup_ideas'));

select qa.ok('accounts 10–18: the first claim links C and moves nothing',
  public.claim_client_data('a1800000-0000-4000-8000-000000000001', 'c1800000-0000-4000-8000-0000000000cc') ->> 'status' = 'claimed');

do $$
declare
  r jsonb := public.claim_client_data('a1800000-0000-4000-8000-000000000001', 'd1800000-0000-4000-8000-0000000000dd', 'merge');
begin
  perform qa.ok('accounts 10–18: the merge reports the phases 10–18 tables',
    r ->> 'status' = 'merged'
    and r -> 'moved' @> '{"gig_feeds": 0, "gig_publications": 1, "venues": 1}'
    and (to_regclass('public.mashup_ideas') is null or r -> 'moved' @> '{"mashup_ideas": 1}')
    and r -> 'kept' @> '{"gig_feeds": 1, "venues": 1}', r::text);
end
$$;

select qa.ok('accounts 10–18: the account''s feed wins; the device''s stays behind',
  (select token from public.gig_feeds where client_id = 'c1800000-0000-4000-8000-0000000000cc') = 'feed-c18-0123456789abcdefgh'
  and exists (select 1 from public.gig_feeds where client_id = 'd1800000-0000-4000-8000-0000000000dd'));
select qa.ok('accounts 10–18: a residency the account already has stays behind; the moved gig points at the account''s copy',
  (select venue_id from public.gigs where id = 'd1800000-0000-4000-8000-000000000001') = 'c1800000-0000-4000-8000-0000000000a1'
  and (select client_id from public.venues where id = 'd1800000-0000-4000-8000-0000000000a1') = 'd1800000-0000-4000-8000-0000000000dd');
select qa.ok('accounts 10–18: other venues move with their gigs',
  (select client_id from public.venues where id = 'd1800000-0000-4000-8000-0000000000a2') = 'c1800000-0000-4000-8000-0000000000cc'
  and (select venue_id from public.gigs where id = 'd1800000-0000-4000-8000-000000000002') = 'd1800000-0000-4000-8000-0000000000a2');
select qa.ok('accounts 10–18: no gig points at another visitor''s venue after the merge',
  not exists (select 1 from public.gigs g join public.venues v on v.id = g.venue_id where v.client_id <> g.client_id));
select qa.ok('accounts 10–18: publications move with their gigs',
  (select client_id from public.gig_publications where gig_id = 'd1800000-0000-4000-8000-000000000001') = 'c1800000-0000-4000-8000-0000000000cc');
