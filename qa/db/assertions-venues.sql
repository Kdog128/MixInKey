-- Assertions for the venue memory migration (Phase 13,
-- 20261209060000_venues.sql). Run by qa/db/test-migrations.sh after
-- assertions.sql, with the same helpers (snapshot.sql). Uses its own rows.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- ─── 1. Structure (as postgres) ─────────────────────────────────────────────

select qa.ok('venues structure: RLS enabled', relrowsecurity) from pg_class where oid = 'public.venues'::regclass;

select qa.ok(
  'venues structure: one anon+authenticated policy scoped by client id',
  count(*) = 1
  and bool_and(p.cmd = 'ALL' and p.roles::text[] @> array['anon', 'authenticated'] and not p.roles::text[] && array['public'])
  and bool_and(p.qual like '%mixinkey_client_id()%' and p.with_check like '%mixinkey_client_id()%'),
  string_agg(format('%s %s %s', p.policyname, p.cmd, p.roles), '; ')
)
  from pg_policies p where p.schemaname = 'public' and p.tablename = 'venues';

select qa.ok(
  'venues structure: client_id and gigs.venue_id are indexed',
  exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
           where i.indrelid = 'public.venues'::regclass and a.attname = 'client_id')
  and exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
               where i.indrelid = 'public.gigs'::regclass and a.attname = 'venue_id')
);

select qa.ok(
  'venues additive: gigs gains only venue_id (nullable), and keeps one policy',
  (select is_nullable = 'YES' from information_schema.columns where table_name = 'gigs' and column_name = 'venue_id')
  and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'gigs') = 1
);

insert into public.venues (id, client_id, name, seed_key)
values
  ('ae000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'The Blue Light', 'the-blue-light'),
  ('be000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'B Room', null);
insert into public.gigs (id, client_id, name) values
  ('ae100000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Venue Gig A'),
  ('be100000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Venue Gig B');

-- ─── 2. Visitors ────────────────────────────────────────────────────────────

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');
select qa.scalar_is('venues visitor A: sees only its venue', 'select string_agg(name, '','') from public.venues', 'The Blue Light');
select qa.row_count('venues visitor A: sets its gig''s venue',
  $sql$update public.gigs set venue_id = 'ae000000-0000-4000-8000-000000000001' where id = 'ae100000-0000-4000-8000-000000000001'$sql$, 1);
select qa.denied('venues visitor A: can''t point its gig at B''s venue',
  $sql$update public.gigs set venue_id = 'be000000-0000-4000-8000-000000000001' where id = 'ae100000-0000-4000-8000-000000000001'$sql$);
select qa.denied('venues visitor A: can''t create a venue for B',
  $sql$insert into public.venues (client_id, name) values ('22222222-2222-4222-8222-222222222222', 'x')$sql$);
select qa.row_count('venues visitor A: archiving B''s venue changes 0 rows',
  $sql$update public.venues set archived_at = now() where id = 'be000000-0000-4000-8000-000000000001'$sql$, 0);

select qa.headers('{}');
select qa.scalar_is('venues no header: no rows', 'select count(*) from public.venues', '0');

-- ─── 3. Constraints and foreign keys (as postgres) ──────────────────────────

reset role;
select qa.headers('{}');

do $$
declare
  stmt text;
  label text;
begin
  for label, stmt in
    select * from (values
      ('an empty venue name', $sql$insert into public.venues (client_id, name) values ('c', '')$sql$),
      ('a room of 0 people', $sql$insert into public.venues (client_id, name, room_size) values ('c', 'x', 0)$sql$),
      ('a second seed of one residency', $sql$insert into public.venues (client_id, name, seed_key) values ('11111111-1111-4111-8111-111111111111', 'Again', 'the-blue-light')$sql$),
      ('an empty city', $sql$insert into public.venues (client_id, name, city) values ('c', 'x', '')$sql$)
    ) v(label, stmt)
  loop
    begin
      execute stmt;
      perform qa.ok(format('venues constraint: rejects %s', label), false, 'statement succeeded');
    exception
      when check_violation or unique_violation or not_null_violation then
        perform qa.ok(format('venues constraint: rejects %s', label), true, sqlstate);
      when others then
        perform qa.ok(format('venues constraint: rejects %s', label), false, format('unexpected %s: %s', sqlstate, sqlerrm));
    end;
  end loop;
end
$$;

select qa.denied('venues trigger: even the service role can''t link a gig to another visitor''s venue',
  $sql$update public.gigs set venue_id = 'be000000-0000-4000-8000-000000000001' where id = 'ae100000-0000-4000-8000-000000000001'$sql$);

delete from public.venues where id = 'ae000000-0000-4000-8000-000000000001';
select qa.ok('venues fk: deleting a venue keeps its gigs (venue_id set null)',
  (select venue_id from public.gigs where id = 'ae100000-0000-4000-8000-000000000001') is null);
