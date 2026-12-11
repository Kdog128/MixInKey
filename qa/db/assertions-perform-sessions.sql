-- Assertions for perform_sessions' saved-set check
-- (20261210030000_perform_sessions_setlist_owner.sql): a visitor's session
-- may point at its own saved set, not another visitor's. Run by
-- qa/db/test-migrations.sh after assertions.sql, with the same helpers
-- (snapshot.sql). Uses its own rows.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.setlists (id, client_id, name) values
  ('b1700000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Perform Set A'),
  ('b2700000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Perform Set B');

set role anon;
select qa.visitor('22222222-2222-4222-8222-222222222222');

select qa.succeeds('perform sessions visitor B: starts a session on its own saved set', $sql$
  insert into public.perform_sessions (id, client_id, setlist_id)
  values ('b5700000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'b2700000-0000-4000-8000-000000000002')
$sql$);
select qa.denied('perform sessions visitor B: can''t start a session on A''s saved set', $sql$
  insert into public.perform_sessions (client_id, setlist_id)
  values ('22222222-2222-4222-8222-222222222222', 'b1700000-0000-4000-8000-000000000001')
$sql$);
select qa.denied('perform sessions visitor B: can''t point its session at A''s saved set', $sql$
  update public.perform_sessions set setlist_id = 'b1700000-0000-4000-8000-000000000001'
   where id = 'b5700000-0000-4000-8000-000000000001'
$sql$);

reset role;
select qa.headers('{}');
delete from public.perform_sessions where id = 'b5700000-0000-4000-8000-000000000001';
delete from public.setlists where id in ('b1700000-0000-4000-8000-000000000001', 'b2700000-0000-4000-8000-000000000002');
