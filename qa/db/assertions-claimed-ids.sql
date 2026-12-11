-- Assertions for 20261209110000_claimed_ids_need_account.sql: once claimed, a
-- visitor id opens its rows through the anon key only with the claiming
-- account's session. Run by qa/db/test-migrations.sh after assertions.sql
-- (helpers from snapshot.sql). Uses its own users and visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');
select set_config('request.jwt.claim.sub', '', false);

insert into auth.users (id, email) values
  ('dddddddd-0000-4000-8000-000000000001', 'claimed-owner@example.com'),
  ('dddddddd-0000-4000-8000-000000000002', 'someone-else@example.com');
insert into public.gigs (id, client_id, name) values
  ('d1d1d1d1-0000-4000-8000-000000000001', 'd1d1d1d1-0000-4000-8000-0000000000aa', 'Claimed gig'),
  ('d2d2d2d2-0000-4000-8000-000000000002', 'd2d2d2d2-0000-4000-8000-0000000000bb', 'Guest gig');
select public.claim_client_data('dddddddd-0000-4000-8000-000000000001', 'd1d1d1d1-0000-4000-8000-0000000000aa');

-- The old guest id, no session: nothing to read, write or delete.
set role anon;
select qa.visitor('d1d1d1d1-0000-4000-8000-0000000000aa');
select qa.row_count('claimed ids: the anon key with a claimed id reads nothing',
  'select 1 from public.gigs', 0);
select qa.denied('claimed ids: … nor adds rows under it', $sql$
  insert into public.gigs (client_id, name) values ('d1d1d1d1-0000-4000-8000-0000000000aa', 'Sneaked in')
$sql$);
select qa.row_count('claimed ids: … nor changes the account''s rows', $sql$update public.gigs set name = 'Changed'$sql$, 0);
select qa.row_count('claimed ids: … nor deletes them', 'delete from public.gigs', 0);

-- Someone else's session with the claimed id: the same.
set role authenticated;
select set_config('request.jwt.claim.sub', 'dddddddd-0000-4000-8000-000000000002', false);
select qa.row_count('claimed ids: another account''s session with the claimed id reads nothing',
  'select 1 from public.gigs', 0);

-- The account's own session: its rows as before.
select set_config('request.jwt.claim.sub', 'dddddddd-0000-4000-8000-000000000001', false);
select qa.row_count('claimed ids: the claiming account''s session reads its rows',
  $sql$select 1 from public.gigs where name = 'Claimed gig'$sql$, 1);
select qa.succeeds('claimed ids: … and writes them', $sql$
  insert into public.gigs (client_id, name) values ('d1d1d1d1-0000-4000-8000-0000000000aa', 'Account gig')
$sql$);

-- A guest id nobody claimed: unchanged, with or without a session.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select qa.visitor('d2d2d2d2-0000-4000-8000-0000000000bb');
select qa.row_count('claimed ids: an unclaimed guest id still reads its rows with the anon key',
  'select 1 from public.gigs', 1);
select qa.succeeds('claimed ids: … and writes them', $sql$
  insert into public.gigs (client_id, name) values ('d2d2d2d2-0000-4000-8000-0000000000bb', 'Guest gig 2')
$sql$);

reset role;
select qa.headers('{}');
select qa.ok('claimed ids: nothing changed under the claimed id but the account''s own insert',
  (select string_agg(name, ', ' order by name) from public.gigs where client_id = 'd1d1d1d1-0000-4000-8000-0000000000aa') = 'Account gig, Claimed gig',
  (select string_agg(name, ', ' order by name) from public.gigs where client_id = 'd1d1d1d1-0000-4000-8000-0000000000aa'));
select qa.ok('claimed ids: mixinkey_client_id stays callable by anon and authenticated (the policies call it)',
  has_function_privilege('anon', 'public.mixinkey_client_id()', 'execute')
  and has_function_privilege('authenticated', 'public.mixinkey_client_id()', 'execute'), '');
