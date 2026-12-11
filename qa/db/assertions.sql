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
     where p.schemaname = 'public' and p.tablename = t and p.permissive = 'PERMISSIVE';
    -- Restrictive policies only narrow it further (Phase 8: perform_sessions' saved-set owner, section 13).
    perform qa.ok(format('structure: %s has one permissive anon+authenticated policy scoped by client id', t), ok, detail);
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
-- tok-a2-pool-… is a tracklist-scope token (despite its name): since
-- 20261209047000_share_scope_set_owner it no longer opens the pool. Section 13
-- checks another gig's pool token returns only that gig.
select qa.ok('shared_gig: a tracklist token returns null (pool scope only)',
  public.shared_gig('tok-a2-pool-0123456789abcdef') is null);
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


-- ─── 11. Phase 6: shared_tracklist(token) (20261209040000_review_share) ─────

reset role;
select qa.headers('{}');

select qa.ok(
  'shared_tracklist: STABLE and SECURITY DEFINER with a fixed search_path',
  p.provolatile = 's' and p.prosecdef and p.proconfig::text like '%search_path=%',
  format('volatile=%s definer=%s config=%s', p.provolatile, p.prosecdef, p.proconfig)
)
  from pg_proc p where p.oid = 'public.shared_tracklist(text)'::regprocedure;

select qa.ok(
  'shared_tracklist: anon and authenticated may call it, nobody else through PUBLIC',
  has_function_privilege('anon', 'public.shared_tracklist(text)', 'execute')
  and has_function_privilege('authenticated', 'public.shared_tracklist(text)', 'execute')
  and not exists (
    select 1 from aclexplode((select proacl from pg_proc where oid = 'public.shared_tracklist(text)'::regprocedure)) x
     where x.grantee = 0
  )
);

-- Fixtures: visitor A's played gig (an earlier ended run, the ended set, a
-- later live rehearsal and a Chill session), A's other played gig, and B's.
insert into public.gigs (id, client_id, name, brief, venue_notes, gig_date, status, review_rating, review_notes, mix_url)
values
  ('a9000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Played Night',
   'Private brief text', 'private venue note', '2026-12-05', 'reviewed', 4, 'private review note', 'https://soundcloud.com/dj/played-night'),
  ('a9000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Other Night', '', null, null, 'played', null, null, null),
  ('b9000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'B Night', '', null, null, 'played', null, null, null);

insert into public.perform_sessions (id, client_id, gig_id, mode, status, plan, started_at, ended_at)
values
  ('a9500000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'perform', 'ended',
   '[{"spotify_id": "sp-early", "name": "Early Run"}]', '2026-12-05 21:00+00', '2026-12-05 21:30+00'),
  ('a9500000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'perform', 'ended',
   '[{"spotify_id": "sp-p1", "name": "Planned One", "artist": "Plan Artist"}, {"spotify_id": "sp-p2", "name": "Planned Two"}, {"spotify_id": "sp-unplayed", "name": "Never Played Secret"}]',
   '2026-12-05 22:00+00', '2026-12-05 23:00+00'),
  ('a9500000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'perform', 'live',
   '[]', '2026-12-06 10:00+00', null),
  ('a9500000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'chill', 'ended',
   '[]', '2026-12-07 10:00+00', '2026-12-07 11:00+00'),
  ('a9500000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000002', 'perform', 'ended',
   '[]', '2026-12-05 22:00+00', '2026-12-05 23:00+00'),
  ('b9500000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'b9000000-0000-4000-8000-000000000001', 'perform', 'ended',
   '[]', '2026-12-05 22:00+00', '2026-12-05 23:00+00');

insert into public.perform_events (client_id, session_id, type, at, position, source, spotify_id, track, payload)
values
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000001', 'track_started', '2026-12-05 21:00+00', 0, 'manual', 'sp-early',
   '{"spotify_id": "sp-early", "name": "Early Run", "artist": "Old"}', '{}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'session_started', '2026-12-05 22:00+00', null, 'manual', null, null, '{}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'track_started', '2026-12-05 22:00+00', 0, 'manual', 'sp-p1',
   '{"spotify_id": "sp-p1", "name": "Planned One", "artist": "Plan Artist", "image": "https://i.example/1.jpg", "bpm": 124, "camelot_label": "8A", "duration_ms": 300000, "secret": "x-secret-field"}', '{}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'request_accepted', '2026-12-05 22:04+00', 1, 'manual', 'sp-req',
   '{"spotify_id": "sp-req", "name": "Requested", "artist": "Req Artist"}', '{"request_id": "c0000000-0000-4000-8000-000000000001", "guest": "Guest Name Secret", "score": 81}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'track_started', '2026-12-05 22:05+00', 1, 'controller', 'sp-req',
   '{"spotify_id": "sp-req", "name": "Requested", "artist": "Req Artist", "bpm": 126, "camelot_label": "9A"}', '{"request_id": "c0000000-0000-4000-8000-000000000001", "guest": "Guest Name Secret"}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'crowd_reaction', '2026-12-05 22:06+00', 1, 'crowd', 'sp-req',
   null, '{"counts": {"fire": 3, "ice": 0, "hands": 1}}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'track_started', '2026-12-05 22:10+00', 2, 'manual', 'sp-off',
   '{"spotify_id": "sp-off", "name": "Off Plan Pick", "artist": "Bench Artist", "bpm": 127, "camelot_label": "9A"}', '{"off_plan": "bench"}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000002', 'session_ended', '2026-12-05 23:00+00', null, 'manual', null, null, '{"counts": {"played": 3}}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000003', 'track_started', '2026-12-06 10:00+00', 0, 'manual', 'sp-rehearsal',
   '{"spotify_id": "sp-rehearsal", "name": "Rehearsal Track", "artist": "Live"}', '{}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000004', 'track_started', '2026-12-07 10:00+00', 0, 'auto', 'sp-chill',
   '{"spotify_id": "sp-chill", "name": "Chill Track", "artist": "Chill"}', '{}'),
  ('11111111-1111-4111-8111-111111111111', 'a9500000-0000-4000-8000-000000000005', 'track_started', '2026-12-05 22:00+00', 0, 'manual', 'sp-other',
   '{"spotify_id": "sp-other", "name": "Other Gig Track", "artist": "Other"}', '{}'),
  ('22222222-2222-4222-8222-222222222222', 'b9500000-0000-4000-8000-000000000001', 'track_started', '2026-12-05 22:00+00', 0, 'manual', 'sp-b',
   '{"spotify_id": "sp-b", "name": "B Gig Track", "artist": "B"}', '{}');

insert into public.share_tokens (token, client_id, gig_id, scope, expires_at, revoked_at)
values
  ('tok-a9-tracklist-0123456789ab', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'tracklist', null, null),
  ('tok-a9-pool-0123456789abcdef0', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'pool', null, null),
  ('tok-a9-revoked-0123456789abcd', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'tracklist', null, now()),
  ('tok-a9-expired-0123456789abcd', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'tracklist', now() - interval '1 minute', null),
  ('tok-a9b-tracklist-0123456789a', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000002', 'tracklist', null, null),
  ('tok-b9-tracklist-0123456789ab', '22222222-2222-4222-8222-222222222222', 'b9000000-0000-4000-8000-000000000001', 'tracklist', null, null);

set role anon;
select qa.headers('{}');

select qa.scalar_is('shared_tracklist: anon gets gig, session and events only',
  $sql$select string_agg(k, ',' order by k) from jsonb_object_keys(public.shared_tracklist('tok-a9-tracklist-0123456789ab')) k$sql$,
  'events,gig,session');
select qa.scalar_is('shared_tracklist: the gig''s public fields only (with the mix link)',
  $sql$select string_agg(k || '=' || coalesce(public.shared_tracklist('tok-a9-tracklist-0123456789ab') -> 'gig' ->> k, '-'), ',' order by k)
         from jsonb_object_keys(public.shared_tracklist('tok-a9-tracklist-0123456789ab') -> 'gig') k$sql$,
  'end_time=-,gig_date=2026-12-05,mix_url=https://soundcloud.com/dj/played-night,name=Played Night,start_time=-,status=reviewed');
select qa.scalar_is('shared_tracklist: picks the gig''s latest ended Perform-mode set (not the live rehearsal, the earlier run or Chill)',
  $sql$select (public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{session,started_at}')::timestamptz = '2026-12-05 22:00+00'
         and public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{session,status}' = 'ended'$sql$,
  'true');
select qa.scalar_is('shared_tracklist: the played-order events of that set only, in time order',
  $sql$select string_agg(concat_ws(':', e ->> 'type', e #>> '{track,name}'), ' | ' order by ord)
         from jsonb_array_elements(public.shared_tracklist('tok-a9-tracklist-0123456789ab') -> 'events') with ordinality x(e, ord)$sql$,
  'track_started:Planned One | track_started:Requested | track_started:Off Plan Pick | session_ended');
select qa.scalar_is('shared_tracklist: the plan is spotify ids of played tracks only (unplayed plan entries stay private, 20261209120000)',
  $sql$select public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{session,plan}'$sql$,
  '["sp-p1"]');
select qa.scalar_is('shared_tracklist: a track keeps BPM, key, artwork and length; payload says off-plan source and request yes/no',
  $sql$select concat_ws('/',
    public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{events,0,track,bpm}',
    public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{events,0,track,camelot_label}',
    public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{events,0,track,image}',
    public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{events,0,track,duration_ms}',
    public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{events,1,payload,request}',
    public.shared_tracklist('tok-a9-tracklist-0123456789ab') #>> '{events,2,payload,off_plan}')$sql$,
  '124/8A/https://i.example/1.jpg/300000/true/bench');
select qa.ok('shared_tracklist: no client ids, row ids, notes, guests, request ids, crowd taps, unplayed titles or extra track fields',
  public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%client_id%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%11111111-1111%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%a9000000-0000%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%a9500000-0000%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%c0000000-0000%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%Private brief%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%private%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%Guest Name Secret%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%Never Played Secret%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%sp-unplayed%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%sp-p2%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%x-secret-field%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%"score"%'
  and public.shared_tracklist('tok-a9-tracklist-0123456789ab')::text not like '%"counts"%'
  and not (public.shared_tracklist('tok-a9-tracklist-0123456789ab') -> 'gig' ? 'review_rating'));
select qa.scalar_is('shared_tracklist: another gig''s token returns only that gig''s set',
  $sql$select concat_ws('/', public.shared_tracklist('tok-a9b-tracklist-0123456789a') #>> '{gig,name}',
         (select string_agg(e #>> '{track,name}', ',') from jsonb_array_elements(public.shared_tracklist('tok-a9b-tracklist-0123456789a') -> 'events') e))$sql$,
  'Other Night/Other Gig Track');
select qa.scalar_is('shared_tracklist: another visitor''s token returns only their set',
  $sql$select concat_ws('/', public.shared_tracklist('tok-b9-tracklist-0123456789ab') #>> '{gig,name}',
         (select string_agg(e #>> '{track,name}', ',') from jsonb_array_elements(public.shared_tracklist('tok-b9-tracklist-0123456789ab') -> 'events') e))$sql$,
  'B Night/B Gig Track');
select qa.ok('shared_tracklist: revoked token returns null', public.shared_tracklist('tok-a9-revoked-0123456789abcd') is null);
select qa.ok('shared_tracklist: expired token returns null', public.shared_tracklist('tok-a9-expired-0123456789abcd') is null);
select qa.ok('shared_tracklist: pool-scope token returns null', public.shared_tracklist('tok-a9-pool-0123456789abcdef0') is null);
select qa.ok('shared_tracklist: backup-scope token returns null', public.shared_tracklist('tok-a-backup-0123456789abcd') is null);
select qa.ok('shared_tracklist: unknown and null tokens return null',
  public.shared_tracklist('tok-unknown-0123456789abcdef') is null and public.shared_tracklist(null) is null);
select qa.ok('shared_gig: a tracklist token no longer opens the pool view (pool scope only since 20261209060000)',
  public.shared_gig('tok-a9-tracklist-0123456789ab') is null);

select qa.headers('{"x-share-token": "tok-a9-tracklist-0123456789ab"}');
select qa.scalar_is('shared_tracklist: the token opens no table (sessions, events, gigs, tokens)',
  $sql$select (select count(*) from public.perform_sessions) + (select count(*) from public.perform_events)
            + (select count(*) from public.gigs) + (select count(*) from public.share_tokens)$sql$, '0');
select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.scalar_is('shared_tracklist: visitor B still reads none of A''s sessions or events directly',
  $sql$select (select count(*) from public.perform_sessions where client_id = '11111111-1111-4111-8111-111111111111')
            + (select count(*) from public.perform_events where client_id = '11111111-1111-4111-8111-111111111111')$sql$, '0');

-- A gig with no Perform-mode set: session null, no events.
reset role;
select qa.headers('{}');
insert into public.gigs (id, client_id, name) values ('a9000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Not Played Yet');
insert into public.share_tokens (token, client_id, gig_id, scope)
values ('tok-a9c-tracklist-0123456789a', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000003', 'tracklist');
set role anon;
select qa.scalar_is('shared_tracklist: a gig that hasn''t been played has session null and no events',
  $sql$select concat_ws('/', public.shared_tracklist('tok-a9c-tracklist-0123456789a') #>> '{gig,name}',
         coalesce(public.shared_tracklist('tok-a9c-tracklist-0123456789a') ->> 'session', 'null'),
         jsonb_array_length(public.shared_tracklist('tok-a9c-tracklist-0123456789a') -> 'events'))$sql$,
  'Not Played Yet/null/0');
select qa.headers('{"x-share-token": "tok-a9-tracklist-0123456789ab"}');
select qa.row_count('shared_tracklist: holding the token, anon can''t un-revoke a token or rewrite the set',
  $sql$with t as (update public.share_tokens set revoked_at = null where token = 'tok-a9-revoked-0123456789abcd' returning 1),
         e as (update public.perform_events set position = 9 where session_id = 'a9500000-0000-4000-8000-000000000002' returning 1)
       select * from t union all select * from e$sql$, 0);
reset role;
select qa.headers('{}');

-- ─── 12. Phase 7b: accounts and the client_id claim (20261209046000_accounts_claim) ──
--
-- Users U1 = aaaaaaaa-…-01, U2 = …-02. Visitors C = 33333333-… (claimed first
-- by U1, becomes U1's canonical id), D = 44444444-… (U1's second device,
-- merged), E = 55555555-… (U2's own). Concurrent claims run from two psql
-- sessions in qa/db/test-migrations.sh after this file.

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'u1@example.com'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'u2@example.com');

insert into public.gigs (id, client_id, name) values
  ('c1000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'C gig'),
  ('d1000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'D gig'),
  ('e1000000-0000-4000-8000-000000000001', '55555555-5555-4555-8555-555555555555', 'E gig');
insert into public.setlists (id, name, client_id, gig_id) values
  ('c2000000-0000-4000-8000-000000000001', 'C set', '33333333-3333-4333-8333-333333333333', 'c1000000-0000-4000-8000-000000000001'),
  ('d2000000-0000-4000-8000-000000000001', 'D set', '44444444-4444-4444-8444-444444444444', null);
insert into public.setlist_tracks (setlist_id, spotify_id, position) values
  ('c2000000-0000-4000-8000-000000000001', 'sp-c1', 1),
  ('c2000000-0000-4000-8000-000000000001', 'sp-c2', 2),
  ('d2000000-0000-4000-8000-000000000001', 'sp-d1', 1);
insert into public.favorites (client_id, spotify_id, name) values
  ('33333333-3333-4333-8333-333333333333', 'sp-1', 'One'),
  ('33333333-3333-4333-8333-333333333333', 'sp-2', 'Two'),
  ('44444444-4444-4444-8444-444444444444', 'sp-2', 'Two (device D)'),
  ('44444444-4444-4444-8444-444444444444', 'sp-3', 'Three');
insert into public.taste_profiles (client_id, answers) values
  ('33333333-3333-4333-8333-333333333333', '{"q1": "a"}'),
  ('44444444-4444-4444-8444-444444444444', '{"q1": "b"}');
insert into public.gig_pool_tracks (client_id, gig_id, position, spotify_id, title, artist) values
  ('33333333-3333-4333-8333-333333333333', 'c1000000-0000-4000-8000-000000000001', 0, 'sp-c1', 'C One', 'C Artist'),
  ('44444444-4444-4444-8444-444444444444', 'd1000000-0000-4000-8000-000000000001', 0, 'sp-d1', 'D One', 'D Artist');
insert into public.perform_sessions (id, client_id, gig_id) values
  ('d3000000-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'd1000000-0000-4000-8000-000000000001');
insert into public.perform_events (client_id, session_id, type) values
  ('44444444-4444-4444-8444-444444444444', 'd3000000-0000-4000-8000-000000000001', 'track_started');
insert into public.share_tokens (token, client_id, gig_id, scope) values
  ('tok-d1-pool-0123456789abcdefgh', '44444444-4444-4444-8444-444444444444', 'd1000000-0000-4000-8000-000000000001', 'pool');
insert into public.festival_lookups (client_id, url, url_hash, searches) values
  ('44444444-4444-4444-8444-444444444444', 'https://d.example.org/lineup', repeat('d', 64), 0);

-- Structure
select qa.ok('accounts: RLS enabled on account_links',
  (select relrowsecurity from pg_class where oid = 'public.account_links'::regclass));
select qa.ok('accounts: RLS enabled on client_claims',
  (select relrowsecurity from pg_class where oid = 'public.client_claims'::regclass));
select qa.ok('accounts: a visitor id can be claimed once (primary key on client_claims.client_id)',
  exists (select 1 from pg_constraint where conrelid = 'public.client_claims'::regclass and contype = 'p'
           and conkey = array[(select attnum from pg_attribute where attrelid = 'public.client_claims'::regclass and attname = 'client_id')]));
select qa.ok('accounts: one canonical id per account and one account per canonical id (unique keys)',
  (select count(*) from pg_constraint where conrelid = 'public.account_links'::regclass and contype in ('p', 'u')) = 2);

-- Every per-visitor table (a client_id column) is covered by the claim, except the account tables themselves.
select qa.ok('accounts: client_data_counts covers every public table with a client_id column',
  not exists (
    select 1 from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'client_id'
       and c.table_name not in ('account_links', 'client_claims')
       and not (public.client_data_counts('33333333-3333-4333-8333-333333333333') ? c.table_name)),
  (select string_agg(c.table_name, ', ') from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'client_id'
      and c.table_name not in ('account_links', 'client_claims')
      and not (public.client_data_counts('33333333-3333-4333-8333-333333333333') ? c.table_name)));

-- Who may call the functions
set role anon;
select qa.denied('accounts: anon may not call claim_client_data',
  $sql$select public.claim_client_data('aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333')$sql$);
select qa.denied('accounts: anon may not call account_claim_preview',
  $sql$select public.account_claim_preview('aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333')$sql$);
select qa.denied('accounts: anon may not call client_data_counts',
  $sql$select public.client_data_counts('33333333-3333-4333-8333-333333333333')$sql$);
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', false);
select qa.denied('accounts: authenticated may not call claim_client_data, even for itself',
  $sql$select public.claim_client_data('aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333')$sql$);
select qa.denied('accounts: authenticated may not write account_links directly',
  $sql$insert into public.account_links (user_id, client_id) values ('aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333')$sql$);
select qa.denied('accounts: authenticated may not write client_claims directly',
  $sql$insert into public.client_claims (client_id, user_id, canonical_client_id, mode) values ('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'claim')$sql$);
reset role;
select set_config('request.jwt.claim.sub', '', false);

set role service_role;
do $$
declare
  u1 constant uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  u2 constant uuid := 'aaaaaaaa-0000-4000-8000-000000000002';
  c constant text := '33333333-3333-4333-8333-333333333333';
  d constant text := '44444444-4444-4444-8444-444444444444';
  e constant text := '55555555-5555-4555-8555-555555555555';
  r jsonb;
  first jsonb;
  p jsonb;
begin
  p := public.account_claim_preview(u1, c);
  perform qa.ok('preview: before any claim, no canonical id, unclaimed, the device''s counts',
    p -> 'canonical_client_id' = 'null'::jsonb and p -> 'claim' = 'null'::jsonb
    and (p #>> '{device,gigs}')::int = 1 and (p #>> '{device,favorites}')::int = 2 and (p #>> '{device,setlist_tracks}')::int = 2
    and p -> 'account' = 'null'::jsonb, p::text);

  -- Claim once
  first := public.claim_client_data(u1, c);
  perform qa.ok('claim: the first claim links the visitor id as the account''s canonical id',
    first ->> 'status' = 'claimed' and first ->> 'canonical_client_id' = c and first ->> 'mode' = 'claim'
    and (first #>> '{moved,gigs}')::int = 1 and (first #>> '{moved,favorites}')::int = 2, first::text);
  perform qa.ok('claim: the first claim moves nothing (rows stay under the visitor id)',
    (select count(*) from public.gigs where client_id = c) = 1 and (select count(*) from public.favorites where client_id = c) = 2);
  perform qa.ok('claim: account_links and client_claims each got one row',
    (select count(*) from public.account_links where user_id = u1 and client_id = c) = 1
    and (select count(*) from public.client_claims where client_id = c and user_id = u1 and canonical_client_id = c) = 1);

  -- Idempotent re-claim
  r := public.claim_client_data(u1, c);
  perform qa.ok('claim: claiming again is a no-op with the same result (status already)',
    r ->> 'status' = 'already' and r -> 'moved' = first -> 'moved' and r ->> 'claimed_at' = first ->> 'claimed_at'
    and r ->> 'canonical_client_id' = c, r::text);
  r := public.claim_client_data(u1, c, 'merge');
  perform qa.ok('claim: a merge of the canonical id itself is a no-op too', r ->> 'status' = 'already', r::text);
  perform qa.ok('claim: still exactly one claim row and one link',
    (select count(*) from public.client_claims where user_id = u1) = 1 and (select count(*) from public.account_links where user_id = u1) = 1);

  -- Another account can't claim it
  r := public.claim_client_data(u2, c);
  perform qa.ok('claim: another account can''t claim an already-claimed visitor id (taken)', r = '{"status": "taken"}'::jsonb, r::text);
  r := public.claim_client_data(u2, c, 'merge');
  perform qa.ok('claim: nor merge it (taken)', r = '{"status": "taken"}'::jsonb, r::text);
  perform qa.ok('claim: a refused claim writes nothing',
    not exists (select 1 from public.account_links where user_id = u2) and not exists (select 1 from public.client_claims where user_id = u2));
  p := public.account_claim_preview(u2, c);
  perform qa.ok('preview: another account''s claim reveals no counts',
    p -> 'claim' = '{"mine": false}'::jsonb and p -> 'device' = 'null'::jsonb and p -> 'account' = 'null'::jsonb, p::text);

  -- Second device: claim mode doesn't write, it asks
  r := public.claim_client_data(u1, d);
  perform qa.ok('second device: claim mode answers needs_merge with the canonical id and writes nothing',
    r ->> 'status' = 'needs_merge' and r ->> 'canonical_client_id' = c
    and not exists (select 1 from public.client_claims where client_id = d), r::text);
  p := public.account_claim_preview(u1, d);
  perform qa.ok('preview: second device sees both sides',
    p ->> 'canonical_client_id' = c and p -> 'claim' = 'null'::jsonb
    and (p #>> '{device,gigs}')::int = 1 and (p #>> '{device,favorites}')::int = 2
    and (p #>> '{account,gigs}')::int = 1 and (p #>> '{account,favorites}')::int = 2, p::text);

  -- Merge
  first := public.claim_client_data(u1, d, 'merge');
  perform qa.ok('merge: moves the device''s rows to the canonical id and reports counts',
    first ->> 'status' = 'merged' and first ->> 'canonical_client_id' = c
    and (first #>> '{moved,gigs}')::int = 1 and (first #>> '{moved,setlists}')::int = 1 and (first #>> '{moved,setlist_tracks}')::int = 1
    and (first #>> '{moved,gig_pool_tracks}')::int = 1 and (first #>> '{moved,perform_sessions}')::int = 1
    and (first #>> '{moved,perform_events}')::int = 1 and (first #>> '{moved,share_tokens}')::int = 1
    and (first #>> '{moved,festival_lookups}')::int = 1
    and (first #>> '{moved,favorites}')::int = 1 and (first #>> '{kept,favorites}')::int = 1
    and (first #>> '{moved,taste_profiles}')::int = 0 and (first #>> '{kept,taste_profiles}')::int = 1, first::text);
  perform qa.ok('merge: the rows now belong to the canonical id (ids and links unchanged)',
    (select client_id from public.gigs where id = 'd1000000-0000-4000-8000-000000000001') = c
    and (select client_id from public.perform_sessions where id = 'd3000000-0000-4000-8000-000000000001') = c
    and (select count(*) from public.setlist_tracks t join public.setlists s on s.id = t.setlist_id where s.client_id = c) = 3
    and (select client_id from public.share_tokens where token = 'tok-d1-pool-0123456789abcdefgh') = c);
  perform qa.ok('merge: the account keeps its favorite and taste profile; the device''s duplicates stay behind, not deleted',
    (select name from public.favorites where client_id = c and spotify_id = 'sp-2') = 'Two'
    and (select name from public.favorites where client_id = d and spotify_id = 'sp-2') = 'Two (device D)'
    and (select count(*) from public.favorites where client_id = c) = 3
    and (select answers ->> 'q1' from public.taste_profiles where client_id = c) = 'a'
    and exists (select 1 from public.taste_profiles where client_id = d));
  perform qa.ok('merge: the shared pool link still resolves after the move',
    public.shared_gig('tok-d1-pool-0123456789abcdefgh') #>> '{gig,name}' = 'D gig');

  r := public.claim_client_data(u1, d, 'merge');
  perform qa.ok('merge: merging again is a no-op with the recorded result',
    r ->> 'status' = 'already' and r -> 'moved' = first -> 'moved' and r -> 'kept' = first -> 'kept'
    and (select count(*) from public.gigs where client_id = c) = 2, r::text);
  r := public.claim_client_data(u2, d, 'merge');
  perform qa.ok('merge: another account can''t take a merged visitor id', r = '{"status": "taken"}'::jsonb, r::text);

  -- U2's own claim works independently
  r := public.claim_client_data(u2, e);
  perform qa.ok('claim: a second account claims its own visitor id', r ->> 'status' = 'claimed' and r ->> 'canonical_client_id' = e, r::text);

  -- Bad input
  begin
    perform public.claim_client_data(u1, 'not-a-uuid');
    perform qa.ok('claim: a malformed visitor id is refused', false, 'succeeded');
  exception when invalid_parameter_value then
    perform qa.ok('claim: a malformed visitor id is refused', true);
  end;
  begin
    perform public.claim_client_data(u1, e, 'steal');
    perform qa.ok('claim: an unknown mode is refused', false, 'succeeded');
  exception when invalid_parameter_value then
    perform qa.ok('claim: an unknown mode is refused', true);
  end;
end
$$;
reset role;

-- Another user's data isn't readable
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000002', false);
select qa.visitor('55555555-5555-4555-8555-555555555555');
select qa.scalar_is('accounts RLS: U2 reads only its own account link',
  $sql$select string_agg(client_id, ',') from public.account_links$sql$, '55555555-5555-4555-8555-555555555555');
select qa.scalar_is('accounts RLS: U2 reads only its own claims',
  $sql$select count(*)::text from public.client_claims where user_id <> 'aaaaaaaa-0000-4000-8000-000000000002'$sql$, '0');
select qa.scalar_is('accounts RLS: U2 (signed in, own visitor header) can''t read U1''s gigs',
  $sql$select count(*)::text from public.gigs where client_id = '33333333-3333-4333-8333-333333333333'$sql$, '0');
-- Only the server and the claim functions write account links (select is all a signed-in account is granted).
select qa.denied('accounts RLS: U2 can''t re-point U1''s link at itself',
  $sql$update public.account_links set user_id = 'aaaaaaaa-0000-4000-8000-000000000002'$sql$);
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', false);
select qa.headers('{}');
select qa.scalar_is('accounts RLS: U1 reads its link and both of its claims',
  $sql$select (select count(*) from public.account_links)::text || '/' || (select count(*) from public.client_claims)::text$sql$, '1/2');
reset role;
set role anon;
select qa.denied('accounts RLS: anon reads no links', $sql$select count(*) from public.account_links$sql$);
select qa.denied('accounts RLS: anon reads no claims', $sql$select count(*) from public.client_claims$sql$);
reset role;
select set_config('request.jwt.claim.sub', '', false);
select qa.headers('{}');

-- ─── Phase 7: Festival Match lookup ledger (20261209045000_festival_lookups.sql) ──

select qa.ok('festival_lookups: RLS enabled', (select relrowsecurity from pg_class where oid = 'public.festival_lookups'::regclass));
select qa.ok('festival_lookups: client_id is not null and indexed',
  (select attnotnull from pg_attribute where attrelid = 'public.festival_lookups'::regclass and attname = 'client_id')
  and exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'festival_lookups' and indexdef like '%(client_id%'));
select qa.scalar_is('festival_lookups: only a select policy (visitors read their own rows, never write)',
  $sql$select string_agg(policyname || ':' || cmd, ',' order by policyname) from pg_policies where schemaname = 'public' and tablename = 'festival_lookups'$sql$,
  'festival_lookups_visitor_read:SELECT');

insert into public.festival_lookups (client_id, url, url_hash, searches, festival)
values
  ('11111111-1111-4111-8111-111111111111', 'https://goldenhourfest.com/lineup', repeat('a', 64), 1, '{"name": "Golden Hour", "acts": [{"name": "Amani Sol"}]}'),
  ('22222222-2222-4222-8222-222222222222', 'https://other.example.org/', repeat('b', 64), 1, '{}');

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');
select qa.scalar_is('festival_lookups: visitor A reads only their own lookup',
  $sql$select string_agg(url, ',') from public.festival_lookups$sql$, 'https://goldenhourfest.com/lineup');
select qa.denied('festival_lookups: visitor A can''t add a lookup through the anon key (caps stay server-side)',
  $sql$insert into public.festival_lookups (client_id, url, url_hash) values ('11111111-1111-4111-8111-111111111111', 'https://x.org/', repeat('c', 64))$sql$);
select qa.denied('festival_lookups: visitor A can''t delete their own lookups to reset the caps',
  $sql$delete from public.festival_lookups$sql$);
select qa.denied('festival_lookups: visitor A can''t rewrite a lookup',
  $sql$update public.festival_lookups set searches = 0$sql$);
select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.scalar_is('festival_lookups: visitor B never sees A''s lookup',
  $sql$select count(*) from public.festival_lookups where client_id = '11111111-1111-4111-8111-111111111111'$sql$, '0');
select qa.headers('{}');
select qa.scalar_is('festival_lookups: no client id, no rows', $sql$select count(*) from public.festival_lookups$sql$, '0');
reset role;
select qa.scalar_is('festival_lookups: both rows still there after the anon attempts',
  $sql$select sum(searches) from public.festival_lookups$sql$, '2');
do $$
begin
  insert into public.festival_lookups (client_id, url, url_hash) values ('11111111-1111-4111-8111-111111111111', 'https://x.org/', 'short');
  perform qa.ok('festival_lookups: a url_hash must be a SHA-256 hex digest (64 chars)', false, 'insert succeeded');
exception when check_violation then
  perform qa.ok('festival_lookups: a url_hash must be a SHA-256 hex digest (64 chars)', true);
end
$$;

-- ─── 13. Phase 8: share scope + saved-set owner (20261209047000_share_scope_set_owner) ─

reset role;
select qa.headers('{}');

select qa.ok('phase 8: shared_gig is still STABLE, SECURITY DEFINER, fixed search_path, returns jsonb',
  p.provolatile = 's' and p.prosecdef and p.proconfig @> array['search_path=""'] and p.prorettype = 'jsonb'::regtype)
  from pg_proc p where p.oid = 'public.shared_gig(text)'::regprocedure;
select qa.ok('phase 8: shared_gig keeps its grants (anon + authenticated, not PUBLIC)',
  has_function_privilege('anon', 'public.shared_gig(text)', 'execute')
  and has_function_privilege('authenticated', 'public.shared_gig(text)', 'execute')
  and not exists (
    select 1 from aclexplode((select proacl from pg_proc where oid = 'public.shared_gig(text)'::regprocedure)) x
     where x.grantee = 0));

insert into public.share_tokens (token, client_id, gig_id, scope, expires_at, revoked_at)
values
  ('tok-a9-pool-revoked-0123456789', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'pool', null, now()),
  ('tok-a9-pool-expired-0123456789', '11111111-1111-4111-8111-111111111111', 'a9000000-0000-4000-8000-000000000001', 'pool', now() - interval '1 minute', null);

set role anon;
select qa.headers('{}');
select qa.scalar_is('phase 8: anon, no client id — a live pool token still opens its own gig''s pool (scope pool)',
  $sql$select concat_ws('/', public.shared_gig('tok-a9-pool-0123456789abcdef0') #>> '{gig,name}', public.shared_gig('tok-a9-pool-0123456789abcdef0') ->> 'scope')$sql$,
  'Played Night/pool');
select qa.ok('phase 8: anon — a live tracklist token gets null from shared_gig (no pool through it)',
  public.shared_gig('tok-a9-tracklist-0123456789ab') is null
  and public.shared_gig('tok-b9-tracklist-0123456789ab') is null);
select qa.ok('phase 8: anon — the same tracklist token still opens shared_tracklist',
  public.shared_tracklist('tok-a9-tracklist-0123456789ab') is not null);
select qa.ok('phase 8: anon — revoked and expired tracklist tokens get null from both functions',
  public.shared_gig('tok-a9-revoked-0123456789abcd') is null and public.shared_gig('tok-a9-expired-0123456789abcd') is null
  and public.shared_tracklist('tok-a9-revoked-0123456789abcd') is null and public.shared_tracklist('tok-a9-expired-0123456789abcd') is null);
select qa.ok('phase 8: anon — revoked and expired pool tokens get null',
  public.shared_gig('tok-a9-pool-revoked-0123456789') is null and public.shared_gig('tok-a9-pool-expired-0123456789') is null);
select qa.ok('phase 8: anon — a pool token gets null from shared_tracklist',
  public.shared_tracklist('tok-a9-pool-0123456789abcdef0') is null);
select qa.ok('phase 8: anon — backup, crowd and unknown tokens get null from shared_gig',
  public.shared_gig('tok-a-backup-0123456789abcd') is null and public.shared_gig('tok-unknown-0123456789abcdef') is null);
select qa.row_count('phase 8: a share token is read-only — anon can''t revoke or re-scope it without the owner''s client id',
  $sql$update public.share_tokens set scope = 'pool' where token = 'tok-a9-tracklist-0123456789ab'$sql$, 0);
reset role;

-- Saved sets for the perform_sessions owner check.
insert into public.setlists (id, name, client_id)
values
  ('0d000000-0000-4000-8000-0000000000a1', 'A''s phase 8 set', '11111111-1111-4111-8111-111111111111'),
  ('0d000000-0000-4000-8000-0000000000b1', 'B''s phase 8 set', '22222222-2222-4222-8222-222222222222');

select qa.scalar_is('phase 8: two restrictive policies guard perform_sessions.setlist_id',
  $sql$select string_agg(policyname || ':' || cmd || ':' || permissive, ',' order by policyname) from pg_policies
        where schemaname = 'public' and tablename = 'perform_sessions' and permissive = 'RESTRICTIVE'$sql$,
  'perform_sessions_own_setlist_insert:INSERT:RESTRICTIVE,perform_sessions_own_setlist_update:UPDATE:RESTRICTIVE');
select qa.ok('phase 8: mixinkey_owns_setlist is SECURITY DEFINER with a fixed search_path, callable by anon',
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.mixinkey_owns_setlist(uuid)'::regprocedure)
  and has_function_privilege('anon', 'public.mixinkey_owns_setlist(uuid)', 'execute'));

set role anon;
select qa.visitor('11111111-1111-4111-8111-111111111111');
select qa.ok('phase 8: owns_setlist — A owns A''s set, not B''s',
  public.mixinkey_owns_setlist('0d000000-0000-4000-8000-0000000000a1') and not public.mixinkey_owns_setlist('0d000000-0000-4000-8000-0000000000b1'));
select qa.succeeds('phase 8: A starts a session on A''s own saved set',
  $sql$insert into public.perform_sessions (id, client_id, setlist_id) values ('a8000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '0d000000-0000-4000-8000-0000000000a1')$sql$);
select qa.succeeds('phase 8: A starts a session with no saved set',
  $sql$insert into public.perform_sessions (id, client_id) values ('a8000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111')$sql$);
select qa.denied('phase 8: A can''t start a session naming B''s saved set',
  $sql$insert into public.perform_sessions (id, client_id, setlist_id) values ('a8000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '0d000000-0000-4000-8000-0000000000b1')$sql$);
select qa.denied('phase 8: A can''t point an own session at B''s saved set',
  $sql$update public.perform_sessions set setlist_id = '0d000000-0000-4000-8000-0000000000b1' where id = 'a8000000-0000-4000-8000-000000000002'$sql$);
select qa.row_count('phase 8: A can still update an own session (and clear its set)',
  $sql$update public.perform_sessions set setlist_id = null where id = 'a8000000-0000-4000-8000-000000000001'$sql$, 1);
select qa.visitor('22222222-2222-4222-8222-222222222222');
select qa.row_count('phase 8: B can''t see or touch A''s sessions',
  $sql$update public.perform_sessions set setlist_id = '0d000000-0000-4000-8000-0000000000b1' where id = 'a8000000-0000-4000-8000-000000000002'$sql$, 0);
select qa.headers('{}');
select qa.denied('phase 8: no client id, no session on any set',
  $sql$insert into public.perform_sessions (id, client_id, setlist_id) values ('a8000000-0000-4000-8000-000000000004', '', '0d000000-0000-4000-8000-0000000000a1')$sql$);
reset role;
select qa.scalar_is('phase 8: the service role (the API) is not limited by the policies',
  $sql$select count(*) from public.perform_sessions where id in ('a8000000-0000-4000-8000-000000000001', 'a8000000-0000-4000-8000-000000000002') and setlist_id is null$sql$, '2');

-- Catch-all: every table the migrations add to public has RLS on (the
-- baseline tables predate this schema; see docs/SECRETS.md "Anon key and
-- legacy tables").
select qa.scalar_is('phase 8: every table the migrations add has RLS enabled',
  $sql$select coalesce(string_agg(c.relname, ',' order by c.relname), 'none')
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
          and c.relname not in ('tracks_cache', 'bridge_cache', 'next_track_cache', 'favorites', 'setlists', 'setlist_tracks', 'comparison_history', 'sf7x7_guard')$sql$,
  'none');
