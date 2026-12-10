-- Assertions for 20261209170000_start_research_run.sql: one dig or re-dig at
-- a time per gig. Run by qa/db/test-migrations.sh after assertions.sql
-- (helpers from snapshot.sql). Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.gigs (id, client_id, name) values
  ('a1100000-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001', 'One dig'),
  ('a1100000-0000-4000-8000-000000000002', 'a1a1a1a1-0000-4000-8000-000000000002', 'Someone else''s');

create temp table start_results (n int, r jsonb);
insert into start_results select 1, public.start_research_run('a1a1a1a1-0000-4000-8000-000000000001', 'a1100000-0000-4000-8000-000000000001',
  '{"kind": "dig", "status": "queued", "stage": "Queued", "client_id": "someone-else", "input": {"brief": "x"}}');
insert into start_results select 2, public.start_research_run('a1a1a1a1-0000-4000-8000-000000000001', 'a1100000-0000-4000-8000-000000000001',
  '{"kind": "dig", "status": "queued", "stage": "Queued"}');

select qa.ok('start research run: the first start creates the run under the visitor''s id, with defaults for the rest',
  (select (r ->> 'created')::boolean from start_results where n = 1)
  and (select r #>> '{run,client_id}' from start_results where n = 1) = 'a1a1a1a1-0000-4000-8000-000000000001'
  and (select r #>> '{run,input,brief}' from start_results where n = 1) = 'x'
  and (select r #> '{run,log}' from start_results where n = 1) = '[]'::jsonb, '');
select qa.ok('start research run: a second start while it''s queued answers the same run and inserts nothing',
  not (select (r ->> 'created')::boolean from start_results where n = 2)
  and (select r #>> '{run,id}' from start_results where n = 2) = (select r #>> '{run,id}' from start_results where n = 1)
  and (select count(*) from public.research_runs where gig_id = 'a1100000-0000-4000-8000-000000000001') = 1, '');

update public.research_runs set status = 'succeeded' where gig_id = 'a1100000-0000-4000-8000-000000000001';
insert into start_results select 3, public.start_research_run('a1a1a1a1-0000-4000-8000-000000000001', 'a1100000-0000-4000-8000-000000000001',
  '{"kind": "redig", "status": "queued"}');
select qa.ok('start research run: once it finished, a re-dig starts',
  (select (r ->> 'created')::boolean from start_results where n = 3)
  and (select count(*) from public.research_runs where gig_id = 'a1100000-0000-4000-8000-000000000001') = 2, '');

do $$
begin
  perform public.start_research_run('a1a1a1a1-0000-4000-8000-000000000001', 'a1100000-0000-4000-8000-000000000002', '{"kind": "dig"}');
  perform qa.ok('start research run: refuses another visitor''s gig', false, 'accepted');
exception when others then
  perform qa.ok('start research run: refuses another visitor''s gig', sqlstate = '23503', sqlstate);
end $$;

select qa.ok('start research run: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.start_research_run(text, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.start_research_run(text, uuid, jsonb)', 'execute'), '');
