-- Assertions for 20261211000000_visitor_claim_keys.sql: the claim keys are
-- the server's alone, one per visitor id, and the claim leaves them where
-- they are. Run by qa/db/test-migrations.sh after assertions.sql (helpers
-- from snapshot.sql). Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

select qa.ok('claim keys: RLS on, no policies',
  (select relrowsecurity from pg_class where oid = 'public.visitor_claim_keys'::regclass)
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'visitor_claim_keys'), '');
select qa.ok('claim keys: no client_id column, so the claim and client_data_counts leave them alone',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'visitor_claim_keys' and column_name = 'client_id'), '');

set role service_role;
insert into public.visitor_claim_keys (visitor_id, key_hash) values ('b5b5b5b5-0000-4000-8000-000000000001', repeat('a', 64));
-- What POST /api/account/key does (lib/account/claim-key.ts: upsert, ignoring duplicates).
insert into public.visitor_claim_keys (visitor_id, key_hash) values ('b5b5b5b5-0000-4000-8000-000000000001', repeat('b', 64))
  on conflict (visitor_id) do nothing;
select qa.ok('claim keys: the first registration stays (a second one for the id does nothing)',
  (select key_hash from public.visitor_claim_keys where visitor_id = 'b5b5b5b5-0000-4000-8000-000000000001') = repeat('a', 64), '');
do $$
begin
  insert into public.visitor_claim_keys (visitor_id, key_hash) values ('b5b5b5b5-0000-4000-8000-000000000002', 'plain-key');
  perform qa.ok('claim keys: only a SHA-256 hex digest is stored', false, 'accepted');
exception when check_violation then
  perform qa.ok('claim keys: only a SHA-256 hex digest is stored', true);
end $$;
reset role;

set role anon;
select qa.headers('{"x-client-id": "b5b5b5b5-0000-4000-8000-000000000001"}');
select qa.denied('claim keys: anon can''t read them', $sql$select count(*) from public.visitor_claim_keys$sql$);
select qa.denied('claim keys: anon can''t register one', $sql$insert into public.visitor_claim_keys (visitor_id, key_hash) values ('b5b5b5b5-0000-4000-8000-000000000003', repeat('c', 64))$sql$);
reset role;
set role authenticated;
select qa.denied('claim keys: authenticated can''t read them', $sql$select count(*) from public.visitor_claim_keys$sql$);
reset role;
select qa.headers('{}');
