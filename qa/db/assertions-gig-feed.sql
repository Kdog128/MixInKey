-- Assertions for the public gigs feed migration (Phase 14,
-- 20261209050000_gig_feed.sql). Run by qa/db/test-migrations.sh after
-- assertions.sql, with the same helpers (snapshot.sql). Uses its own gigs, so
-- it doesn't depend on what assertions.sql left behind.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- ─── 1. Structure (as postgres) ─────────────────────────────────────────────

select qa.ok(format('feed structure: RLS enabled on %s', t), c.relrowsecurity)
  from unnest(array['gig_feeds', 'gig_publications']) t
  join pg_class c on c.oid = format('public.%I', t)::regclass;

select qa.ok(
  format('feed structure: %s has one anon+authenticated policy scoped by client id', t),
  count(*) = 1
  and bool_and(p.cmd = 'ALL' and p.roles::text[] @> array['anon', 'authenticated'] and not p.roles::text[] && array['public'])
  and bool_and(p.qual like '%mixinkey_client_id()%' and p.with_check like '%mixinkey_client_id()%'),
  string_agg(format('%s %s %s', p.policyname, p.cmd, p.roles), '; ')
)
  from unnest(array['gig_feeds', 'gig_publications']) t
  left join pg_policies p on p.schemaname = 'public' and p.tablename = t
 group by t;

select qa.ok(
  'feed structure: gig_publications has an index leading on client_id (gig_id is the primary key)',
  exists (
    select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
     where i.indrelid = 'public.gig_publications'::regclass and a.attname = 'client_id'
  )
);

select qa.ok(
  'feed additive: gigs has no new columns (publishing lives in its own table)',
  not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'gigs'
       and column_name in ('token', 'venue', 'show_times', 'flyer_url', 'tracklist_url', 'public', 'published')
  )
);

insert into public.gigs (id, client_id, name, brief, venue_notes, gig_date)
values
  ('f1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Feed Gig A', 'brief A', 'private A', '2026-12-11'),
  ('f2000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'Feed Gig B', 'brief B', null, '2026-12-12');

-- ─── 2. Visitor A: its feed and publications ────────────────────────────────

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');

select qa.succeeds('feed visitor A: turns its feed on', $sql$
  insert into public.gig_feeds (client_id, token, title) values ('11111111-1111-4111-8111-111111111111', 'feed-a-0123456789abcdefgh', 'DJ A')
$sql$);
select qa.succeeds('feed visitor A: publishes its gig', $sql$
  insert into public.gig_publications (gig_id, client_id, venue, flyer_url)
  values ('f1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'The Blue Light', 'https://example.test/flyer.jpg')
$sql$);
select qa.row_count('feed visitor A: new link (token) for its feed', $sql$
  update public.gig_feeds set token = 'feed-a-new-0123456789abcdef' where client_id = '11111111-1111-4111-8111-111111111111'
$sql$, 1);
select qa.scalar_is('feed visitor A: reads its feed and publication',
  $sql$select (select title from public.gig_feeds) || ' / ' || (select venue from public.gig_publications)$sql$, 'DJ A / The Blue Light');

select qa.denied('feed visitor A: can''t publish B''s gig', $sql$
  insert into public.gig_publications (gig_id, client_id) values ('f2000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111')
$sql$);
select qa.denied('feed visitor A: can''t make a feed for B', $sql$
  insert into public.gig_feeds (client_id, token) values ('22222222-2222-4222-8222-222222222222', 'feed-forged-0123456789abcdef')
$sql$);

-- ─── 3. Visitor B and no header see nothing of A's ──────────────────────────

select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.scalar_is('feed visitor B: sees 0 of A''s feeds and publications',
  $sql$select (select count(*) from public.gig_feeds) + (select count(*) from public.gig_publications)$sql$, '0');
select qa.row_count('feed visitor B: unpublishing A''s gig removes 0 rows',
  $sql$delete from public.gig_publications where gig_id = 'f1000000-0000-4000-8000-000000000001'$sql$, 0);
select qa.row_count('feed visitor B: taking over A''s token changes 0 rows',
  $sql$update public.gig_feeds set client_id = '22222222-2222-4222-8222-222222222222'$sql$, 0);

select qa.headers('{}');
select qa.scalar_is('feed no header: no feeds or publications',
  $sql$select (select count(*) from public.gig_feeds) + (select count(*) from public.gig_publications)$sql$, '0');
select qa.headers('{"x-share-token": "feed-a-new-0123456789abcdef"}');
select qa.scalar_is('feed token as a header: still no rows (no anon read path)',
  $sql$select (select count(*) from public.gig_feeds) + (select count(*) from public.gig_publications)$sql$, '0');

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
      ('a short feed token', $sql$insert into public.gig_feeds (client_id, token) values ('c1', 'short')$sql$),
      ('a second feed for one visitor', $sql$insert into public.gig_feeds (client_id, token) values ('11111111-1111-4111-8111-111111111111', 'feed-a-second-0123456789abc')$sql$),
      ('a reused feed token', $sql$insert into public.gig_feeds (client_id, token) values ('c2', 'feed-a-new-0123456789abcdef')$sql$),
      ('a feed title over 100 characters', $sql$insert into public.gig_feeds (client_id, token, title) values ('c3', 'feed-c3-0123456789abcdefgh', repeat('x', 101))$sql$),
      ('a flyer link that isn''t http(s)', $sql$update public.gig_publications set flyer_url = 'javascript:alert(1)' where gig_id = 'f1000000-0000-4000-8000-000000000001'$sql$),
      ('a tracklist link that isn''t http(s)', $sql$update public.gig_publications set tracklist_url = 'data:text/html,x' where gig_id = 'f1000000-0000-4000-8000-000000000001'$sql$),
      ('an empty public venue', $sql$update public.gig_publications set venue = '' where gig_id = 'f1000000-0000-4000-8000-000000000001'$sql$)
    ) v(label, stmt)
  loop
    begin
      execute stmt;
      perform qa.ok(format('feed constraint: rejects %s', label), false, 'statement succeeded');
    exception
      when check_violation or unique_violation or not_null_violation then
        perform qa.ok(format('feed constraint: rejects %s', label), true, sqlstate);
      when others then
        perform qa.ok(format('feed constraint: rejects %s', label), false, format('unexpected %s: %s', sqlstate, sqlerrm));
    end;
  end loop;
end
$$;

delete from public.gigs where id = 'f1000000-0000-4000-8000-000000000001';
select qa.ok('feed fk: deleting a gig unpublishes it and keeps the feed',
  not exists (select 1 from public.gig_publications where gig_id = 'f1000000-0000-4000-8000-000000000001')
  and exists (select 1 from public.gig_feeds where client_id = '11111111-1111-4111-8111-111111111111'));
