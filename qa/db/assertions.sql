-- Assertions for the DJ set cycle migrations, run by qa/db/test-migrations.sh
-- after bootstrap → baseline → snapshot → every migration. Each check records
-- PASS/FAIL in qa.results through the helpers in snapshot.sql; the script
-- prints them and fails if any failed. Extend this file when a phase adds a
-- migration.
--
-- Visitors: A = 11111111-…, B = 22222222-… (the shape lib/visitor-id.ts accepts).
-- "As visitor X" means role anon (or authenticated) with the PostgREST header
-- {"x-client-id": X}, which is exactly what anon-key requests carry.

\set ON_ERROR_STOP 1

create function qa.cycle_tables()
returns text[]
language sql
immutable
as $$
  select array[
    'gigs', 'gig_pool_tracks', 'gig_bench_tracks', 'track_reactions', 'taste_profiles',
    'research_runs', 'perform_sessions', 'perform_events', 'guest_requests', 'share_tokens'
  ]
$$;
grant execute on function qa.cycle_tables() to anon, authenticated, service_role;

-- ─── 1. Structure (as postgres) ─────────────────────────────────────────────

do $$
declare
  t text;
  has_rls boolean;
  not_null boolean;
  indexed boolean;
begin
  foreach t in array qa.cycle_tables() loop
    select c.relrowsecurity into has_rls from pg_class c where c.oid = format('public.%I', t)::regclass;
    perform qa.ok(format('structure: RLS enabled on %s', t), has_rls);

    select a.attnotnull into not_null
      from pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attname = 'client_id';
    perform qa.ok(format('structure: %s.client_id is NOT NULL', t), not_null);

    select exists (
      select 1
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
       where i.indrelid = format('public.%I', t)::regclass and a.attname = 'client_id'
    ) into indexed;
    perform qa.ok(format('structure: %s has an index leading on client_id', t), indexed);
  end loop;
end
$$;

do $$
declare
  t text;
  ok boolean;
  detail text;
begin
  foreach t in array qa.cycle_tables() loop
    select count(*) = 1
           and bool_and(p.cmd = 'ALL' and p.roles::text[] @> array['anon', 'authenticated']
                        and not p.roles::text[] && array['public'])
           and bool_and(p.qual like '%mixinkey_client_id()%' and p.with_check like '%mixinkey_client_id()%'),
           string_agg(format('%s %s %s', p.policyname, p.cmd, p.roles), '; ')
      into ok, detail
      from pg_policies p
     where p.schemaname = 'public' and p.tablename = t;
    perform qa.ok(format('structure: %s has one anon+authenticated policy scoped by client id', t), ok, detail);
  end loop;
end
$$;

-- Every foreign key on a cycle table has an index leading on its column.
select qa.ok(
  'structure: every cycle-table foreign key is indexed',
  count(*) = 0,
  string_agg(format('%s.%s', c.conrelid::regclass, a.attname), ', ')
)
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
 where c.contype = 'f'
   and c.conrelid::regclass::text = any (select format('%s', t) from unnest(qa.cycle_tables()) t)
   and not exists (
     select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]
   );

select qa.ok(
  'structure: setlists.gig_id is indexed',
  exists (
    select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
     where i.indrelid = 'public.setlists'::regclass and a.attname = 'gig_id'
  )
);

select qa.ok(
  'functions: shared_gig is STABLE and SECURITY DEFINER with a fixed search_path',
  p.provolatile = 's' and p.prosecdef and p.proconfig::text like '%search_path=%',
  format('volatile=%s definer=%s config=%s', p.provolatile, p.prosecdef, p.proconfig)
)
  from pg_proc p where p.oid = 'public.shared_gig(text)'::regprocedure;

select qa.ok(
  'functions: anon and authenticated may call shared_gig, nobody else through PUBLIC',
  has_function_privilege('anon', 'public.shared_gig(text)', 'execute')
  and has_function_privilege('authenticated', 'public.shared_gig(text)', 'execute')
  and not exists (
    select 1 from aclexplode((select proacl from pg_proc where oid = 'public.shared_gig(text)'::regprocedure)) x
     where x.grantee = 0
  )
);

select qa.ok(
  format('functions: %s is service-role only', f),
  not has_function_privilege('anon', f, 'execute')
  and not has_function_privilege('authenticated', f, 'execute')
  and has_function_privilege('service_role', f, 'execute')
)
  from unnest(array[
    'public.claim_research_run(text, integer, uuid)',
    'public.heartbeat_research_run(uuid, text, integer)'
  ]) f;

-- ─── 2. Additive only (as postgres) ─────────────────────────────────────────

select qa.ok(
  'additive: every baseline column is unchanged (type, nullability, default)',
  count(*) = 0,
  string_agg(format('%s.%s', b.table_name, b.column_name), ', ')
)
  from qa.baseline_columns b
  left join information_schema.columns c
    on c.table_schema = 'public' and c.table_name = b.table_name and c.column_name = b.column_name
 where c.column_name is null
    or c.data_type <> b.data_type
    or c.is_nullable <> b.is_nullable
    or coalesce(c.column_default, '') <> b.column_default;

select qa.ok(
  'additive: the only new columns on baseline tables are setlists.gig_id and the tracks_cache quality columns',
  coalesce(string_agg(format('%s.%s', c.table_name, c.column_name), ', ' order by c.table_name, c.column_name), '') =
    'setlists.gig_id, tracks_cache.canonical_id, tracks_cache.checked_at, tracks_cache.confidence, tracks_cache.danceability, '
    'tracks_cache.deezer_id, tracks_cache.duration_ms, tracks_cache.energy, tracks_cache.instrumental, tracks_cache.isrc, '
    'tracks_cache.label, tracks_cache.sources',
  string_agg(format('%s.%s', c.table_name, c.column_name), ', ' order by c.table_name, c.column_name)
)
  from information_schema.columns c
 where c.table_schema = 'public'
   and c.table_name in (select distinct table_name from qa.baseline_columns)
   and not exists (
     select 1 from qa.baseline_columns b where b.table_name = c.table_name and b.column_name = c.column_name
   );

select qa.ok(
  'additive: every baseline constraint is unchanged',
  count(*) = 0,
  string_agg(b.conname, ', ')
)
  from qa.baseline_constraints b
 where not exists (
   select 1 from pg_constraint c
    where c.connamespace = 'public'::regnamespace and c.conname = b.conname
      and c.conrelid::regclass::text = b.table_name and pg_get_constraintdef(c.oid) = b.definition
 );

select qa.ok(
  'additive: the only new constraints on baseline tables are setlists_gig_id_fkey and tracks_cache_confidence_check',
  coalesce(string_agg(c.conname, ', ' order by c.conname), '') = 'setlists_gig_id_fkey, tracks_cache_confidence_check',
  string_agg(c.conname, ', ' order by c.conname)
)
  from pg_constraint c
 where c.connamespace = 'public'::regnamespace
   and c.conrelid::regclass::text in (select relname from qa.baseline_tables)
   and not exists (select 1 from qa.baseline_constraints b where b.conname = c.conname);

select qa.ok(
  'additive: RLS flags on baseline tables are unchanged',
  count(*) = 0,
  string_agg(b.relname, ', ')
)
  from qa.baseline_tables b
  join pg_class c on c.relname = b.relname and c.relnamespace = 'public'::regnamespace
 where c.relrowsecurity <> b.relrowsecurity or c.relforcerowsecurity <> b.relforcerowsecurity;

select qa.ok(
  'additive: no new triggers or policies on baseline tables',
  not exists (
    select 1 from pg_trigger t
     where not t.tgisinternal
       and t.tgrelid::regclass::text in (select relname from qa.baseline_tables)
       and not exists (select 1 from qa.baseline_triggers b where b.tgname = t.tgname)
  )
  and not exists (
    select 1 from pg_policies p
     where p.schemaname = 'public'
       and p.tablename in (select relname from qa.baseline_tables)
       and not exists (select 1 from qa.baseline_policies b where b.policyname = p.policyname)
  )
);

select qa.ok(
  'additive: the sf7x7 stand-in is untouched (rows, columns, constraints)',
  (select md5(string_agg(g::text, '|' order by g.id)) from public.sf7x7_guard g) = (select digest from qa.baseline_guard)
  and not exists (select 1 from pg_constraint c where c.conrelid = 'public.sf7x7_guard'::regclass
                   and not exists (select 1 from qa.baseline_constraints b where b.conname = c.conname))
  and (select count(*) from information_schema.columns where table_name = 'sf7x7_guard')
      = (select count(*) from qa.baseline_columns where table_name = 'sf7x7_guard')
);

select qa.ok(
  'additive: existing rows survive (setlist, its track, favorite), gig_id null',
  (select count(*) from public.setlists where name = 'Existing set' and gig_id is null) = 1
  and (select count(*) from public.setlist_tracks where spotify_id = 'sp-existing') = 1
  and (select count(*) from public.favorites where spotify_id = 'sp-existing') = 1
);

-- ─── 3. Visitor A writes and reads its own rows (anon + header) ─────────────

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');

select qa.succeeds('visitor A: creates gigs', $sql$
  insert into public.gigs (id, client_id, name, brief, venue_notes, gig_date, start_time, end_time, peak_time, status)
  values
    ('a1000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Gig A1',
     'Warehouse, 300 people, UKG and house.', 'secret door code 4242', '2026-12-11', '22:00', '02:00', '00:30', 'planned'),
    ('a2000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Gig A2',
     'Rooftop day party.', null, null, null, null, null, 'digging')
$sql$);

select qa.succeeds('visitor A: adds pool tracks to its gigs', $sql$
  insert into public.gig_pool_tracks (client_id, gig_id, position, spotify_id, title, artist, bpm, camelot, energy, genres, sources)
  values
    ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 1, 'sp-2', 'Second Track', 'Artist Two', 128, '8A', 0.7, '{house}', '[{"label": "Beatport", "url": "https://example.test/2", "kind": "web"}]'),
    ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 0, 'sp-1', 'First Track', 'Artist One', 126.5, '7A', 0.6, '{house}', '[]'),
    ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 2, 'sp-3', 'Third Track', 'Artist Three', 130, '9A', 0.8, '{ukg}', '[]'),
    ('11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', 0, 'sp-9', 'Rooftop Opener', 'Artist Nine', 118, '5A', 0.4, '{}', '[]')
$sql$);
select qa.succeeds('visitor A: adds a bench track', $sql$
  insert into public.gig_bench_tracks (client_id, gig_id, position, spotify_id, title, artist, rank_score, origin)
  values ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 0, 'sp-b', 'Bench Only Track', 'Bench Artist', 0.9, 'recs')
$sql$);
select qa.denied('visitor A: can''t queue a research run itself (only the server does, after the spend caps)', $sql$
  insert into public.research_runs (client_id, gig_id)
  values ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001')
$sql$);
-- The server queues it.
reset role;
insert into public.research_runs (id, client_id, gig_id, created_at)
values ('a7000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', now() - interval '1 hour');
set role anon;
select qa.succeeds('visitor A: reacts to a track in its gig', $sql$
  insert into public.track_reactions (client_id, gig_id, reaction, spotify_id, title, artist)
  values ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 'fire', 'sp-1', 'First Track', 'Artist One')
$sql$);
select qa.succeeds('visitor A: saves a taste profile', $sql$
  insert into public.taste_profiles (client_id, answers) values ('11111111-1111-4111-8111-111111111111', '{"q1": "a"}')
$sql$);
select qa.succeeds('visitor A: starts a perform session for its gig', $sql$
  insert into public.perform_sessions (id, client_id, gig_id)
  values ('a5000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001')
$sql$);
select qa.succeeds('visitor A: logs a perform event', $sql$
  insert into public.perform_events (client_id, session_id, type, position, deck, source, confidence)
  values ('11111111-1111-4111-8111-111111111111', 'a5000000-0000-4000-8000-000000000001', 'track_started', 0, 1, 'controller', 0.9)
$sql$);
select qa.succeeds('visitor A: takes a guest request', $sql$
  insert into public.guest_requests (client_id, session_id, title, artist)
  values ('11111111-1111-4111-8111-111111111111', 'a5000000-0000-4000-8000-000000000001', 'Requested Song', 'Guest Fave')
$sql$);

select qa.succeeds('visitor A: mints share tokens', $sql$
  insert into public.share_tokens (token, client_id, gig_id, session_id, scope, expires_at, revoked_at)
  values
    ('tok-a1-pool-0123456789abcdef', '11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', null, 'pool', null, null),
    ('tok-a2-pool-0123456789abcdef', '11111111-1111-4111-8111-111111111111', 'a2000000-0000-4000-8000-000000000002', null, 'tracklist', now() + interval '1 day', null),
    ('tok-a1-revoked-0123456789ab', '11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', null, 'pool', null, now()),
    ('tok-a1-expired-0123456789ab', '11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', null, 'pool', now() - interval '1 minute', null),
    ('tok-a-backup-0123456789abcd', '11111111-1111-4111-8111-111111111111', null, null, 'backup', null, null),
    ('tok-a-crowd-0123456789abcde', '11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'crowd', null, null)
$sql$);

select qa.scalar_is('visitor A: reads its own rows in every table', $sql$
  select concat_ws(',',
    (select count(*) from public.gigs), (select count(*) from public.gig_pool_tracks),
    (select count(*) from public.gig_bench_tracks), (select count(*) from public.track_reactions),
    (select count(*) from public.taste_profiles), (select count(*) from public.research_runs),
    (select count(*) from public.perform_sessions), (select count(*) from public.perform_events),
    (select count(*) from public.guest_requests), (select count(*) from public.share_tokens))
$sql$, '2,4,1,1,1,1,1,1,1,6');

select qa.row_count('visitor A: updates its own gig', $sql$
  update public.gigs set vibe_notes = 'late-night 2-step' where id = 'a1000000-0000-4000-8000-000000000001'
$sql$, 1);

select qa.succeeds('visitor A: updated_at moves forward on update', $sql$
  do $do$
  begin
    update public.gigs set updated_at = '2000-01-01' where id = 'a2000000-0000-4000-8000-000000000002';
    if (select updated_at from public.gigs where id = 'a2000000-0000-4000-8000-000000000002') <= '2000-01-01' then
      raise exception 'updated_at stayed %', (select updated_at from public.gigs where id = 'a2000000-0000-4000-8000-000000000002');
    end if;
  end
  $do$
$sql$);

-- authenticated behaves like anon
set role authenticated;
select qa.scalar_is('visitor A as authenticated: same rows', 'select count(*) from public.gig_pool_tracks', '4');

-- ─── 4. Visitor B can't see or touch A's rows ───────────────────────────────

set role anon;
select qa.visitor('22222222-2222-4222-8222-222222222222');

select qa.succeeds('visitor B: creates its own gig', $sql$
  insert into public.gigs (id, client_id, name) values ('b1000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Gig B')
$sql$);
select qa.succeeds('visitor B: adds a pool track to its gig', $sql$
  insert into public.gig_pool_tracks (client_id, gig_id, title, artist) values ('22222222-2222-4222-8222-222222222222', 'b1000000-0000-4000-8000-000000000001', 'B Track', 'B Artist')
$sql$);
select qa.succeeds('visitor B: starts a session for its gig', $sql$
  insert into public.perform_sessions (id, client_id, gig_id) values ('b5000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'b1000000-0000-4000-8000-000000000001')
$sql$);
select qa.succeeds('visitor B: mints a share token for its gig', $sql$
  insert into public.share_tokens (token, client_id, gig_id, scope) values ('tok-b1-pool-0123456789abcdef', '22222222-2222-4222-8222-222222222222', 'b1000000-0000-4000-8000-000000000001', 'pool')
$sql$);

do $$
declare
  t text;
  a constant text := '11111111-1111-4111-8111-111111111111';
begin
  foreach t in array qa.cycle_tables() loop
    perform qa.scalar_is(format('visitor B: sees 0 of A''s %s rows', t),
      format('select count(*) from public.%I where client_id = %L', t, a), '0');
    if t = 'research_runs' then
      -- Visitors can't write research runs at all (20261210040000_data_api_grants.sql).
      perform qa.denied(format('visitor B: can''t update A''s %s', t),
        format('update public.%I set client_id = client_id where client_id = %L', t, a));
      perform qa.denied(format('visitor B: can''t delete A''s %s', t),
        format('delete from public.%I where client_id = %L', t, a));
    else
      perform qa.row_count(format('visitor B: updating A''s %s changes 0 rows', t),
        format('update public.%I set client_id = client_id where client_id = %L', t, a), 0);
      perform qa.row_count(format('visitor B: deleting A''s %s removes 0 rows', t),
        format('delete from public.%I where client_id = %L', t, a), 0);
    end if;
  end loop;
end
$$;

select qa.scalar_is('visitor B: sees only its own gig', 'select string_agg(name, '','') from public.gigs', 'Gig B');
select qa.row_count('visitor B: updating A''s gig by id changes 0 rows',
  $sql$update public.gigs set name = 'hacked' where id = 'a1000000-0000-4000-8000-000000000001'$sql$, 0);

-- Inserting as A.
select qa.denied('visitor B: can''t insert a gig as A',
  $sql$insert into public.gigs (client_id, name) values ('11111111-1111-4111-8111-111111111111', 'x')$sql$);
select qa.denied('visitor B: can''t insert a taste profile as A',
  $sql$insert into public.taste_profiles (client_id) values ('11111111-1111-4111-8111-111111111111')$sql$);
select qa.denied('visitor B: can''t insert a pool track as A',
  $sql$insert into public.gig_pool_tracks (client_id, gig_id, title, artist) values ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 't', 'a')$sql$);
select qa.denied('visitor B: can''t insert a reaction as A',
  $sql$insert into public.track_reactions (client_id, reaction, title, artist) values ('11111111-1111-4111-8111-111111111111', 'ice', 't', 'a')$sql$);
select qa.denied('visitor B: can''t insert a share token as A',
  $sql$insert into public.share_tokens (token, client_id, scope) values ('tok-forged-0123456789abcdef', '11111111-1111-4111-8111-111111111111', 'backup')$sql$);

-- Attaching B's rows to A's gig or session.
select qa.denied('visitor B: can''t add a pool track to A''s gig',
  $sql$insert into public.gig_pool_tracks (client_id, gig_id, title, artist) values ('22222222-2222-4222-8222-222222222222', 'a1000000-0000-4000-8000-000000000001', 't', 'a')$sql$);
select qa.denied('visitor B: can''t add a bench track to A''s gig',
  $sql$insert into public.gig_bench_tracks (client_id, gig_id, title, artist) values ('22222222-2222-4222-8222-222222222222', 'a1000000-0000-4000-8000-000000000001', 't', 'a')$sql$);
select qa.denied('visitor B: can''t queue research on A''s gig',
  $sql$insert into public.research_runs (client_id, gig_id) values ('22222222-2222-4222-8222-222222222222', 'a1000000-0000-4000-8000-000000000001')$sql$);
select qa.denied('visitor B: can''t react inside A''s gig',
  $sql$insert into public.track_reactions (client_id, gig_id, reaction, title, artist) values ('22222222-2222-4222-8222-222222222222', 'a1000000-0000-4000-8000-000000000001', 'fire', 't', 'a')$sql$);
select qa.denied('visitor B: can''t start a session on A''s gig',
  $sql$insert into public.perform_sessions (client_id, gig_id) values ('22222222-2222-4222-8222-222222222222', 'a1000000-0000-4000-8000-000000000001')$sql$);
select qa.denied('visitor B: can''t log an event in A''s session',
  $sql$insert into public.perform_events (client_id, session_id, type) values ('22222222-2222-4222-8222-222222222222', 'a5000000-0000-4000-8000-000000000001', 'off_plan')$sql$);
select qa.denied('visitor B: can''t add a request to A''s session',
  $sql$insert into public.guest_requests (client_id, session_id, title, artist) values ('22222222-2222-4222-8222-222222222222', 'a5000000-0000-4000-8000-000000000001', 't', 'a')$sql$);
select qa.denied('visitor B: can''t mint a share token for A''s gig',
  $sql$insert into public.share_tokens (token, client_id, gig_id, scope) values ('tok-steal-0123456789abcdef', '22222222-2222-4222-8222-222222222222', 'a1000000-0000-4000-8000-000000000001', 'pool')$sql$);
select qa.denied('visitor B: can''t mint a crowd token for A''s session',
  $sql$insert into public.share_tokens (token, client_id, session_id, scope) values ('tok-steal-crowd-0123456789', '22222222-2222-4222-8222-222222222222', 'a5000000-0000-4000-8000-000000000001', 'crowd')$sql$);

-- Moving B's own rows over to A.
select qa.denied('visitor B: can''t hand its gig to A',
  $sql$update public.gigs set client_id = '11111111-1111-4111-8111-111111111111' where id = 'b1000000-0000-4000-8000-000000000001'$sql$);
select qa.denied('visitor B: can''t move its pool track into A''s gig',
  $sql$update public.gig_pool_tracks set gig_id = 'a1000000-0000-4000-8000-000000000001' where client_id = '22222222-2222-4222-8222-222222222222'$sql$);

set role authenticated;
select qa.scalar_is('visitor B as authenticated: sees 0 of A''s gigs',
  $sql$select count(*) from public.gigs where client_id = '11111111-1111-4111-8111-111111111111'$sql$, '0');

-- ─── 5. No header, or only a share-token header: no table access ────────────

set role anon;
select qa.headers('{}');
do $$
declare
  t text;
begin
  foreach t in array qa.cycle_tables() loop
    perform qa.scalar_is(format('no header: %s returns no rows', t), format('select count(*) from public.%I', t), '0');
  end loop;
end
$$;
select qa.denied('no header: can''t insert a gig with an empty client id',
  $sql$insert into public.gigs (client_id, name) values ('', 'x')$sql$);
select qa.denied('no header: can''t insert a gig as A',
  $sql$insert into public.gigs (client_id, name) values ('11111111-1111-4111-8111-111111111111', 'x')$sql$);

select set_config('request.headers', '', false);
select qa.scalar_is('empty header setting: no rows, no error', 'select count(*) from public.gigs', '0');
select qa.headers('{"x-client-id": "   "}');
select qa.scalar_is('blank x-client-id: no rows', 'select count(*) from public.gigs', '0');

select qa.headers('{"x-share-token": "tok-a1-pool-0123456789abcdef"}');
select qa.scalar_is('x-share-token header alone: no gigs, pool rows or tokens',
  $sql$select (select count(*) from public.gigs) + (select count(*) from public.gig_pool_tracks) + (select count(*) from public.share_tokens)$sql$,
  '0');

-- ─── 6. shared_gig(token): read-only, exactly its gig ───────────────────────

select qa.headers('{}');

select qa.scalar_is('shared_gig: a pool token returns scope, gig and pool only',
  $sql$select string_agg(k, ',' order by k) from jsonb_object_keys(public.shared_gig('tok-a1-pool-0123456789abcdef')) k$sql$,
  'gig,pool,scope');
select qa.scalar_is('shared_gig: returns its gig',
  $sql$select public.shared_gig('tok-a1-pool-0123456789abcdef') #>> '{gig,name}'$sql$, 'Gig A1');
select qa.scalar_is('shared_gig: returns the pool in order (3 tracks)',
  $sql$select string_agg(t ->> 'title', ' | ' order by ord) from jsonb_array_elements(public.shared_gig('tok-a1-pool-0123456789abcdef') -> 'pool') with ordinality x(t, ord)$sql$,
  'First Track | Second Track | Third Track');
select qa.ok('shared_gig: no client_id key anywhere',
  public.shared_gig('tok-a1-pool-0123456789abcdef')::text not like '%client_id%');
select qa.ok('shared_gig: no bench, private notes or row ids',
  not (public.shared_gig('tok-a1-pool-0123456789abcdef') ? 'bench')
  and public.shared_gig('tok-a1-pool-0123456789abcdef')::text not like '%Bench Only Track%'
  and public.shared_gig('tok-a1-pool-0123456789abcdef')::text not like '%secret door code%'
  and public.shared_gig('tok-a1-pool-0123456789abcdef')::text not like '%a1000000-0000%'
  and not (public.shared_gig('tok-a1-pool-0123456789abcdef') -> 'pool' -> 0 ? 'id'));
select qa.scalar_is('shared_gig: another gig''s token returns only that gig',
  $sql$select concat_ws('/', public.shared_gig('tok-a2-pool-0123456789abcdef') #>> '{gig,name}', jsonb_array_length(public.shared_gig('tok-a2-pool-0123456789abcdef') -> 'pool'), public.shared_gig('tok-a2-pool-0123456789abcdef') ->> 'scope')$sql$,
  'Gig A2/1/tracklist');
select qa.scalar_is('shared_gig: another visitor''s token returns their gig',
  $sql$select public.shared_gig('tok-b1-pool-0123456789abcdef') #>> '{gig,name}'$sql$, 'Gig B');
select qa.ok('shared_gig: revoked token returns null', public.shared_gig('tok-a1-revoked-0123456789ab') is null);
select qa.ok('shared_gig: expired token returns null', public.shared_gig('tok-a1-expired-0123456789ab') is null);
select qa.ok('shared_gig: backup-scope token returns null', public.shared_gig('tok-a-backup-0123456789abcd') is null);
select qa.ok('shared_gig: crowd-scope token returns null', public.shared_gig('tok-a-crowd-0123456789abcde') is null);
select qa.ok('shared_gig: unknown token returns null', public.shared_gig('tok-unknown-0123456789abcdef') is null);
select qa.ok('shared_gig: null token returns null', public.shared_gig(null) is null);

-- ─── 7. Research run claims: service role only, lease-aware ─────────────────

select qa.denied('claim_research_run: anon may not call it', $sql$select public.claim_research_run('w')$sql$);
select qa.denied('heartbeat_research_run: anon may not call it',
  $sql$select public.heartbeat_research_run('a7000000-0000-4000-8000-000000000001', 'w')$sql$);
set role authenticated;
select qa.visitor('11111111-1111-4111-8111-111111111111');
select qa.denied('claim_research_run: authenticated may not call it, even for its own run',
  $sql$select public.claim_research_run('w', 60, 'a7000000-0000-4000-8000-000000000001')$sql$);

set role service_role;
select qa.headers('{}');
select qa.scalar_is('service role: bypasses RLS (sees both visitors'' gigs)', 'select count(*) from public.gigs', '3');

do $$
declare
  r public.research_runs;
  run constant uuid := 'a7000000-0000-4000-8000-000000000001';
  later uuid;
begin
  select * into r from public.claim_research_run('worker-1', 60, run);
  perform qa.ok('claim: a queued run is claimed with a lease',
    r.id = run and r.status = 'running' and r.lease_owner = 'worker-1' and r.attempts = 1
    and r.lease_expires_at = now() + interval '60 seconds' and r.heartbeat_at = now() and r.started_at = now(),
    format('%s %s %s attempts=%s', r.status, r.lease_owner, r.lease_expires_at, r.attempts));

  perform qa.ok('claim: an unexpired lease can''t be claimed by another worker',
    not exists (select 1 from public.claim_research_run('worker-2', 60, run)));
  perform qa.ok('heartbeat: only the lease holder can extend it',
    public.heartbeat_research_run(run, 'worker-1') and not public.heartbeat_research_run(run, 'worker-2'));

  update public.research_runs set lease_expires_at = now() - interval '1 second' where id = run;
  select * into r from public.claim_research_run('worker-2', 30, run);
  perform qa.ok('claim: an expired lease is reclaimed by the next worker',
    r.id = run and r.lease_owner = 'worker-2' and r.attempts = 2 and r.lease_expires_at = now() + interval '30 seconds',
    format('%s attempts=%s', r.lease_owner, r.attempts));
  perform qa.ok('heartbeat: the old holder lost the lease', not public.heartbeat_research_run(run, 'worker-1'));

  insert into public.research_runs (client_id, gig_id, kind)
  values ('22222222-2222-4222-8222-222222222222', 'b1000000-0000-4000-8000-000000000001', 'refill')
  returning id into later;
  select * into r from public.claim_research_run('worker-3', 99999);
  perform qa.ok('claim: with no run id, takes the oldest claimable run and caps the lease at 900 s',
    r.id = later and r.lease_expires_at = now() + interval '900 seconds', format('%s %s', r.id, r.lease_expires_at));
  perform qa.ok('claim: nothing left to claim', not exists (select 1 from public.claim_research_run('worker-4')));

  update public.research_runs set status = 'succeeded', finished_at = now() where id = run;
  perform qa.ok('heartbeat: a finished run can''t be extended', not public.heartbeat_research_run(run, 'worker-2'));
end
$$;

-- ─── 8. Constraints (as postgres) ───────────────────────────────────────────

reset role;
select qa.headers('{}');

do $$
declare
  stmt text;
  label text;
begin
  for label, stmt in
    select * from (values
      ('gig status outside the cycle', $sql$insert into public.gigs (client_id, name, status) values ('c', 'x', 'drafting')$sql$),
      ('empty gig name', $sql$insert into public.gigs (client_id, name) values ('c', '')$sql$),
      ('review rating 6', $sql$insert into public.gigs (client_id, name, review_rating) values ('c', 'x', 6)$sql$),
      ('Camelot 13A', $sql$insert into public.gig_pool_tracks (client_id, gig_id, title, artist, camelot) values ('c', 'b1000000-0000-4000-8000-000000000001', 't', 'a', '13A')$sql$),
      ('energy above 1', $sql$insert into public.gig_bench_tracks (client_id, gig_id, title, artist, energy) values ('c', 'b1000000-0000-4000-8000-000000000001', 't', 'a', 7)$sql$),
      ('unknown reaction', $sql$insert into public.track_reactions (client_id, reaction, title, artist) values ('c', 'love', 't', 'a')$sql$),
      ('event type not snake_case', $sql$insert into public.perform_events (client_id, session_id, type) values ('c', 'b5000000-0000-4000-8000-000000000001', 'TrackStarted')$sql$),
      ('guest request with no session or gig', $sql$insert into public.guest_requests (client_id, title, artist) values ('c', 't', 'a')$sql$),
      ('short share token', $sql$insert into public.share_tokens (token, client_id, scope) values ('short', 'c', 'backup')$sql$),
      ('pool share token with no gig', $sql$insert into public.share_tokens (token, client_id, scope) values ('tok-nogig-0123456789abcdef', 'c', 'pool')$sql$),
      ('duplicate track in a gig pool', $sql$insert into public.gig_pool_tracks (client_id, gig_id, title, artist, spotify_id) values ('11111111-1111-4111-8111-111111111111', 'a1000000-0000-4000-8000-000000000001', 't', 'a', 'sp-1')$sql$)
    ) v(label, stmt)
  loop
    begin
      execute stmt;
      perform qa.ok(format('constraint: rejects %s', label), false, 'statement succeeded');
    exception
      when check_violation or unique_violation or not_null_violation then
        perform qa.ok(format('constraint: rejects %s', label), true, sqlstate);
      when others then
        perform qa.ok(format('constraint: rejects %s', label), false, format('unexpected %s: %s', sqlstate, sqlerrm));
    end;
  end loop;
end
$$;

-- Phase 5a/5c (Perform mode, guests, Chill mode): the perform log's whole vocabulary
-- (lib/perform/model.ts) passes perform_events' checks, written through RLS as the visitor
-- into their own session.
set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');
select qa.row_count('perform log: every Phase 5 event type with each source is accepted for the visitor''s own session',
  $sql$insert into public.perform_events (id, client_id, session_id, type, source, position, payload)
    select gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'a5000000-0000-4000-8000-000000000001', t, s, 0, '{"qa": "phase-5a"}'
      from unnest(array['session_started', 'track_started', 'back', 'skipped', 'swapped', 'off_plan', 'session_ended',
                        'track_loaded', 'deck_started', 'transition_started', 'transition_ended', 'track_stopped',
                        'request_accepted', 'crowd_reaction', 'queued']) t
      cross join unnest(array['manual', 'controller', 'auto', 'crowd']) s$sql$, 60);
select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.row_count('perform log: another visitor can''t read those events',
  $sql$update public.perform_events set position = 1 where payload ->> 'qa' = 'phase-5a'$sql$, 0);
reset role;
select qa.headers('{}');
delete from public.perform_events where payload ->> 'qa' = 'phase-5a';

-- ─── 9. Foreign keys on delete (as postgres) ────────────────────────────────

update public.setlists set gig_id = 'a2000000-0000-4000-8000-000000000002' where name = 'Existing set';
insert into public.perform_sessions (id, client_id, setlist_id, mode)
values ('a5000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', '0d000000-0000-4000-8000-000000000001', 'chill');

delete from public.gigs where id = 'a2000000-0000-4000-8000-000000000002';
select qa.ok('fk: deleting a gig unlinks its saved set (set null) and keeps the set',
  (select gig_id from public.setlists where name = 'Existing set') is null
  and (select count(*) from public.setlist_tracks where spotify_id = 'sp-existing') = 1);
select qa.ok('fk: deleting a gig removes its pool and share tokens',
  not exists (select 1 from public.gig_pool_tracks where spotify_id = 'sp-9')
  and not exists (select 1 from public.share_tokens where token = 'tok-a2-pool-0123456789abcdef'));

delete from public.gigs where id = 'a1000000-0000-4000-8000-000000000001';
select qa.scalar_is('fk: deleting a gig cascades pool, bench, sessions, events, requests, tokens',
  $sql$select concat_ws(',',
    (select count(*) from public.gig_pool_tracks where client_id = '11111111-1111-4111-8111-111111111111'),
    (select count(*) from public.gig_bench_tracks where client_id = '11111111-1111-4111-8111-111111111111'),
    (select count(*) from public.research_runs where gig_id is not null and client_id = '11111111-1111-4111-8111-111111111111'),
    (select count(*) from public.perform_sessions where gig_id is not null and client_id = '11111111-1111-4111-8111-111111111111'),
    (select count(*) from public.perform_events where client_id = '11111111-1111-4111-8111-111111111111'),
    (select count(*) from public.guest_requests where client_id = '11111111-1111-4111-8111-111111111111'),
    (select count(*) from public.share_tokens where gig_id is not null and client_id = '11111111-1111-4111-8111-111111111111'))$sql$,
  '0,0,0,0,0,0,0');
select qa.ok('fk: research runs outlive a deleted gig (gig_id set null), so the spend caps still count them',
  (select count(*) from public.research_runs where client_id = '11111111-1111-4111-8111-111111111111' and gig_id is null) > 0);
select qa.ok('fk: reactions outlive a deleted gig (gig_id set null)',
  (select count(*) from public.track_reactions where client_id = '11111111-1111-4111-8111-111111111111' and gig_id is null) = 1);
select qa.ok('fk: the backup token and taste profile survive gig deletion',
  exists (select 1 from public.share_tokens where token = 'tok-a-backup-0123456789abcd')
  and exists (select 1 from public.taste_profiles where client_id = '11111111-1111-4111-8111-111111111111'));

delete from public.setlists where id = '0d000000-0000-4000-8000-000000000001';
select qa.ok('fk: deleting a saved set keeps its perform session (setlist_id set null)',
  (select setlist_id from public.perform_sessions where id = 'a5000000-0000-4000-8000-000000000002') is null);

-- ─── 10. Phase 2: research state (20261209030500_dig_research_state) ───────

reset role;
select qa.headers('{}');

select qa.scalar_is('research state: new research_runs columns, types, defaults and nullability',
  $sql$select string_agg(format('%s %s %s %s', column_name, data_type, is_nullable, coalesce(column_default, '-')), '; ' order by column_name)
         from information_schema.columns
        where table_schema = 'public' and table_name = 'research_runs'
          and column_name in ('candidates', 'cursor', 'searches', 'cached_from')$sql$,
  'cached_from uuid YES -; candidates jsonb NO ''[]''::jsonb; cursor integer NO 0; searches smallint NO 0');

select qa.ok('research state: partial index for the global daily cap',
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'research_runs_spent_created_at_idx'
          and indexdef like '%WHERE (searches > 0)%'));

insert into public.gigs (id, client_id, name)
values ('a8000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Phase 2 gig');
insert into public.research_runs (id, client_id, gig_id, searches, candidates, created_at)
values ('a8100000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111',
        'a8000000-0000-4000-8000-000000000001', 3, '[{"artist": "A", "title": "T"}]', now() - interval '1 minute');
insert into public.research_runs (id, client_id, gig_id, cached_from)
values ('a8100000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
        'a8000000-0000-4000-8000-000000000001', 'a8100000-0000-4000-8000-000000000001');

do $$
declare
  stmt text;
  label text;
begin
  for label, stmt in
    select * from (values
      ('a negative cursor', $sql$update public.research_runs set cursor = -1 where id = 'a8100000-0000-4000-8000-000000000001'$sql$),
      ('negative searches', $sql$update public.research_runs set searches = -1 where id = 'a8100000-0000-4000-8000-000000000001'$sql$),
      ('null candidates', $sql$update public.research_runs set candidates = null where id = 'a8100000-0000-4000-8000-000000000001'$sql$)
    ) v(label, stmt)
  loop
    begin
      execute stmt;
      perform qa.ok(format('research state: rejects %s', label), false, 'statement succeeded');
    exception
      when check_violation or not_null_violation then
        perform qa.ok(format('research state: rejects %s', label), true, sqlstate);
      when others then
        perform qa.ok(format('research state: rejects %s', label), false, format('unexpected %s: %s', sqlstate, sqlerrm));
    end;
  end loop;
end
$$;

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');
select qa.row_count('research state: a visitor can read their own run, new columns included',
  $sql$select 1 from public.research_runs where id = 'a8100000-0000-4000-8000-000000000001' and cursor = 0 and searches = 3$sql$, 1);
select qa.denied('research state: a visitor can''t change their own run (its searches count toward the spend caps)',
  $sql$update public.research_runs set searches = 0 where id = 'a8100000-0000-4000-8000-000000000001'$sql$);
select qa.denied('research state: a visitor can''t delete their own run',
  $sql$delete from public.research_runs where id = 'a8100000-0000-4000-8000-000000000001'$sql$);
select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.row_count('research state: another visitor can''t see it',
  $sql$select 1 from public.research_runs where id = 'a8100000-0000-4000-8000-000000000001'$sql$, 0);
-- The server moves the cursor.
reset role;
update public.research_runs set cursor = 1 where id = 'a8100000-0000-4000-8000-000000000001';

set role service_role;
select qa.headers('{}');
do $$
declare
  r public.research_runs;
begin
  select * into r from public.claim_research_run('worker-p2', 60, 'a8100000-0000-4000-8000-000000000001');
  perform qa.ok('research state: claim_research_run returns the new columns',
    r.id = 'a8100000-0000-4000-8000-000000000001' and r.cursor = 1 and r.searches = 3
    and r.candidates = '[{"artist": "A", "title": "T"}]'::jsonb and r.cached_from is null,
    format('cursor=%s searches=%s candidates=%s', r.cursor, r.searches, r.candidates));
end
$$;

reset role;
select qa.headers('{}');
delete from public.research_runs where id = 'a8100000-0000-4000-8000-000000000001';
select qa.ok('research state: deleting the source run keeps the cached run (cached_from set null)',
  (select cached_from from public.research_runs where id = 'a8100000-0000-4000-8000-000000000002') is null);

