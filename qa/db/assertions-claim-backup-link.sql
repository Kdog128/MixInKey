-- Assertions for 20261209150000_claim_merge_revokes_backup_link.sql: a merge
-- claim turns the device's visitor-wide backup link off and leaves it behind,
-- while its gig links move with their gigs. Run by qa/db/test-migrations.sh
-- after assertions.sql (helpers from snapshot.sql). Uses its own users and
-- visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into auth.users (id, email) values ('eeeeeeee-0000-4000-8000-000000000001', 'backup-link@example.com');
insert into public.gigs (id, client_id, name) values ('e2000000-0000-4000-8000-000000000001', 'e2e2e2e2-0000-4000-8000-000000000002', 'Phone gig');
insert into public.share_tokens (token, client_id, gig_id, scope) values
  ('device-backup-link-0123456789ab', 'e2e2e2e2-0000-4000-8000-000000000002', null, 'backup'),
  ('device-pool-link-0123456789abcd', 'e2e2e2e2-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'pool');

select public.claim_client_data('eeeeeeee-0000-4000-8000-000000000001', 'e1e1e1e1-0000-4000-8000-000000000001');
create temp table backup_link_merge as
  select public.claim_client_data('eeeeeeee-0000-4000-8000-000000000001', 'e2e2e2e2-0000-4000-8000-000000000002', 'merge') as r;

select qa.ok('claim backup link: the device''s backup link is turned off and stays behind',
  (select client_id from public.share_tokens where token = 'device-backup-link-0123456789ab') = 'e2e2e2e2-0000-4000-8000-000000000002'
  and (select revoked_at is not null from public.share_tokens where token = 'device-backup-link-0123456789ab')
  and (select (r #>> '{kept,share_tokens}')::int from backup_link_merge) = 1,
  (select r::text from backup_link_merge));
select qa.ok('claim backup link: the device''s gig links still move with their gig',
  (select client_id from public.share_tokens where token = 'device-pool-link-0123456789abcd') = 'e1e1e1e1-0000-4000-8000-000000000001'
  and (select revoked_at is null from public.share_tokens where token = 'device-pool-link-0123456789abcd')
  and (select (r #>> '{moved,share_tokens}')::int from backup_link_merge) = 1, '');
