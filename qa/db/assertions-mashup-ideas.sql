-- Assertions for the mashup ideas migration (Phase 16,
-- 20261209070000_mashup_ideas.sql). Run by qa/db/test-migrations.sh after
-- assertions.sql, with the same helpers (snapshot.sql). Uses its own gigs and
-- sets, so it doesn't depend on what the other files left behind.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- ─── 1. Structure (as postgres) ─────────────────────────────────────────────

select qa.ok('mashups structure: RLS enabled on mashup_ideas',
  (select relrowsecurity from pg_class where oid = 'public.mashup_ideas'::regclass));

select qa.ok(
  'mashups structure: one anon+authenticated policy scoped by client id, checking the gig and the set',
  count(*) = 1
  and bool_and(p.cmd = 'ALL' and p.roles::text[] @> array['anon', 'authenticated'] and not p.roles::text[] && array['public'])
  and bool_and(p.qual like '%mixinkey_client_id()%' and p.with_check like '%gigs%' and p.with_check like '%setlists%'),
  string_agg(format('%s %s %s', p.policyname, p.cmd, p.roles), '; ')
)
  from pg_policies p where p.schemaname = 'public' and p.tablename = 'mashup_ideas';

select qa.ok(
  'mashups structure: indexes on (client_id, created_at), gig_id and setlist_id',
  (select count(*) from pg_indexes where schemaname = 'public' and tablename = 'mashup_ideas'
     and indexname in ('mashup_ideas_client_created_idx', 'mashup_ideas_gig_id_idx', 'mashup_ideas_setlist_id_idx')) = 3
);

select qa.ok(
  'mashups additive: gigs and setlists have no new columns',
  not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name in ('gigs', 'setlists') and column_name like '%mashup%'
  )
);

insert into public.gigs (id, client_id, name) values
  ('a1600000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Mashup Gig A'),
  ('a2600000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Mashup Gig B');
insert into public.setlists (id, client_id, name) values
  ('b1600000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Set A'),
  ('b2600000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Set B');

-- ─── 2. Visitor A: its ideas ────────────────────────────────────────────────

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');

select qa.succeeds('mashups visitor A: saves an idea to its gig', $sql$
  insert into public.mashup_ideas (id, client_id, gig_id, instrumental, vocal, key_shift)
  values ('c1600000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'a1600000-0000-4000-8000-000000000001',
          '{"title": "Backroom Ritual", "part": "instrumental_track"}', '{"title": "Night Bus Theory", "part": "acapella"}', -1)
$sql$);
select qa.succeeds('mashups visitor A: saves an idea to its set', $sql$
  insert into public.mashup_ideas (client_id, setlist_id, instrumental, vocal)
  values ('11111111-1111-4111-8111-111111111111', 'b1600000-0000-4000-8000-000000000001', '{"title": "I"}', '{"title": "V"}')
$sql$);
select qa.scalar_is('mashups visitor A: reads its 2 ideas', $sql$select count(*) from public.mashup_ideas$sql$, '2');

select qa.denied('mashups visitor A: can''t save an idea to B''s gig', $sql$
  insert into public.mashup_ideas (client_id, gig_id, instrumental, vocal)
  values ('11111111-1111-4111-8111-111111111111', 'a2600000-0000-4000-8000-000000000002', '{}', '{}')
$sql$);
select qa.denied('mashups visitor A: can''t save an idea to B''s set', $sql$
  insert into public.mashup_ideas (client_id, setlist_id, instrumental, vocal)
  values ('11111111-1111-4111-8111-111111111111', 'b2600000-0000-4000-8000-000000000002', '{}', '{}')
$sql$);
select qa.denied('mashups visitor A: can''t move its idea to B''s gig', $sql$
  update public.mashup_ideas set gig_id = 'a2600000-0000-4000-8000-000000000002' where id = 'c1600000-0000-4000-8000-000000000001'
$sql$);
select qa.denied('mashups visitor A: can''t save an idea for B', $sql$
  insert into public.mashup_ideas (client_id, gig_id, instrumental, vocal)
  values ('22222222-2222-4222-8222-222222222222', 'a2600000-0000-4000-8000-000000000002', '{}', '{}')
$sql$);

-- ─── 3. Visitor B and no header see nothing of A's ──────────────────────────

select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.scalar_is('mashups visitor B: sees 0 of A''s ideas', $sql$select count(*) from public.mashup_ideas$sql$, '0');
select qa.row_count('mashups visitor B: deleting A''s idea removes 0 rows',
  $sql$delete from public.mashup_ideas where id = 'c1600000-0000-4000-8000-000000000001'$sql$, 0);
select qa.headers('{}');
select qa.scalar_is('mashups no header: no ideas', $sql$select count(*) from public.mashup_ideas$sql$, '0');

-- ─── 4. Constraints and foreign keys (as postgres) ──────────────────────────

reset role;
select qa.headers('{}');

do $$
declare
  stmt text;
  label text;
begin
  for label, stmt in
    select * from (values
      ('an idea saved nowhere', $sql$insert into public.mashup_ideas (client_id, instrumental, vocal) values ('c1', '{}', '{}')$sql$),
      ('a track that isn''t an object', $sql$insert into public.mashup_ideas (client_id, gig_id, instrumental, vocal) values ('11111111-1111-4111-8111-111111111111', 'a1600000-0000-4000-8000-000000000001', '[]', '{}')$sql$),
      ('a zero key shift', $sql$update public.mashup_ideas set key_shift = 0 where id = 'c1600000-0000-4000-8000-000000000001'$sql$),
      ('a key shift over 6 semitones', $sql$update public.mashup_ideas set key_shift = 7 where id = 'c1600000-0000-4000-8000-000000000001'$sql$),
      ('a note over 500 characters', $sql$update public.mashup_ideas set note = repeat('x', 501) where id = 'c1600000-0000-4000-8000-000000000001'$sql$)
    ) v(label, stmt)
  loop
    begin
      execute stmt;
      perform qa.ok(format('mashups constraint: rejects %s', label), false, 'statement succeeded');
    exception
      when check_violation or not_null_violation then
        perform qa.ok(format('mashups constraint: rejects %s', label), true, sqlstate);
      when others then
        perform qa.ok(format('mashups constraint: rejects %s', label), false, format('unexpected %s: %s', sqlstate, sqlerrm));
    end;
  end loop;
end
$$;

delete from public.gigs where id = 'a1600000-0000-4000-8000-000000000001';
delete from public.setlists where id = 'b1600000-0000-4000-8000-000000000001';
select qa.ok('mashups fk: deleting the gig or the set removes the ideas saved to it',
  not exists (select 1 from public.mashup_ideas where client_id = '11111111-1111-4111-8111-111111111111'));
