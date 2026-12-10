-- Assertions for 20261209080000_accounts_claim_all_tables.sql: a merge claim
-- moves the phases 10–18 track's per-visitor tables too. Run by
-- qa/db/test-migrations.sh after assertions.sql (helpers from snapshot.sql).
-- Uses its own users and visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into auth.users (id, email) values ('cccccccc-0000-4000-8000-000000000001', 'claim-all@example.com');

-- The account's first device (canonical) and a second device with data in every new table.
insert into public.venues (client_id, name, seed_key) values
  ('c1c1c1c1-0000-4000-8000-000000000001', 'The Blue Light', 'the-blue-light');
insert into public.gig_feeds (client_id, token, title) values
  ('c1c1c1c1-0000-4000-8000-000000000001', 'account-feed-token-0123456789', 'DJ KYN');

insert into public.venues (client_id, name, seed_key) values
  ('c2c2c2c2-0000-4000-8000-000000000002', 'The Blue Light', 'the-blue-light'),
  ('c2c2c2c2-0000-4000-8000-000000000002', 'Warehouse 9', null);
insert into public.gigs (client_id, name, venue_id)
  select 'c2c2c2c2-0000-4000-8000-000000000002', 'Device gig', id from public.venues
   where client_id = 'c2c2c2c2-0000-4000-8000-000000000002' and seed_key = 'the-blue-light';
insert into public.gig_feeds (client_id, token, title) values
  ('c2c2c2c2-0000-4000-8000-000000000002', 'device-feed-token-0123456789a', 'Old name');
insert into public.gig_publications (gig_id, client_id)
  select id, client_id from public.gigs where name = 'Device gig';

select qa.ok('claim all tables: counts list venues, gig_feeds and gig_publications',
  (public.client_data_counts('c2c2c2c2-0000-4000-8000-000000000002') ->> 'venues')::int = 2
  and (public.client_data_counts('c2c2c2c2-0000-4000-8000-000000000002') ->> 'gig_feeds')::int = 1
  and (public.client_data_counts('c2c2c2c2-0000-4000-8000-000000000002') ->> 'gig_publications')::int = 1,
  public.client_data_counts('c2c2c2c2-0000-4000-8000-000000000002')::text);

select public.claim_client_data('cccccccc-0000-4000-8000-000000000001', 'c1c1c1c1-0000-4000-8000-000000000001');
create temp table claim_all_result as
  select public.claim_client_data('cccccccc-0000-4000-8000-000000000001', 'c2c2c2c2-0000-4000-8000-000000000002', 'merge') as r;

select qa.ok('claim all tables: the merge succeeds', (select r ->> 'status' from claim_all_result) = 'merged',
  (select r::text from claim_all_result));
select qa.ok('claim all tables: the custom venue moves, the duplicate residency stays behind',
  (select count(*) from public.venues where client_id = 'c1c1c1c1-0000-4000-8000-000000000001') = 2
  and (select count(*) from public.venues where client_id = 'c2c2c2c2-0000-4000-8000-000000000002') = 1
  and (select (r #>> '{kept,venues}')::int from claim_all_result) = 1, '');
select qa.ok('claim all tables: the moved gig points at the account''s copy of the residency',
  (select v.client_id from public.gigs g join public.venues v on v.id = g.venue_id where g.name = 'Device gig')
    = 'c1c1c1c1-0000-4000-8000-000000000001', '');
select qa.ok('claim all tables: the account''s feed wins, the device''s stays behind',
  (select token from public.gig_feeds where client_id = 'c1c1c1c1-0000-4000-8000-000000000001') = 'account-feed-token-0123456789'
  and (select (r #>> '{kept,gig_feeds}')::int from claim_all_result) = 1, '');
select qa.ok('claim all tables: the gig''s publication follows it',
  (select p.client_id from public.gig_publications p join public.gigs g on g.id = p.gig_id where g.name = 'Device gig') = 'c1c1c1c1-0000-4000-8000-000000000001'
  and (select (r #>> '{moved,gig_publications}')::int from claim_all_result) = 1, '');
select qa.ok('claim all tables: anon may not call the widened functions',
  not has_function_privilege('anon', 'public.client_data_counts(text)', 'execute')
  and not has_function_privilege('anon', 'public.claim_client_data(uuid, text, text)', 'execute'), '');
