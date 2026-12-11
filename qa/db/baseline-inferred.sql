-- The tables MixInKey used before the DJ set cycle, reconstructed from the
-- `create table` comments in the code. NOT a migration: production already
-- has these tables (perhaps with extra columns, constraints or policies this
-- file can't see). qa/db/test-migrations.sh loads it so the migrations in
-- supabase/migrations/ run against a realistic base.
--
-- Sources:
--   tracks_cache                lib/tracks-cache.ts
--   bridge_cache                app/api/recommendations/bridge/route.ts
--   next_track_cache            app/api/recommendations/next-track/route.ts
--   favorites                   app/api/favorites/route.ts
--   setlists, setlist_tracks    app/api/setlists/route.ts
--   comparison_history          app/api/history/route.ts
-- Plus sf7x7_guard, a stand-in for the other app's sf7x7_* tables that share
-- the production project: the harness checks the migrations leave it alone.
--
-- RLS state on these tables in production is unknown; they are left without
-- RLS here, like the code comments describe them.

create table tracks_cache (
  spotify_id text primary key,
  artist text,
  title text,
  bpm integer,
  musical_key text,
  camelot_label text,
  source text,
  popularity integer,
  genres text[] default '{}',
  artwork_url text,
  release_date text,
  cached_at timestamptz default now(),
  lookup_attempted_at timestamptz,
  essentia_attempted_at timestamptz
);

create table bridge_cache (
  cache_key text primary key,
  result jsonb not null,
  created_at timestamptz default now()
);

create table next_track_cache (
  cache_key text primary key,
  result jsonb not null,
  created_at timestamptz default now()
);

create table favorites (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  spotify_id text not null,
  name text,
  artist text,
  bpm integer,
  musical_key text,
  camelot text,
  image text,
  saved_at timestamptz default now(),
  unique (client_id, spotify_id)
);

create table setlists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now(),
  client_id text
);

create table setlist_tracks (
  id uuid primary key default gen_random_uuid(),
  setlist_id uuid references setlists (id) on delete cascade,
  spotify_id text not null,
  position integer not null
);

create table comparison_history (
  id uuid primary key default gen_random_uuid(),
  track1_spotify_id text not null,
  track2_spotify_id text not null,
  score int,
  compared_at timestamptz default now(),
  client_id text
);

create table sf7x7_guard (
  id integer primary key,
  label text not null,
  payload jsonb not null default '{}'
);

insert into sf7x7_guard (id, label, payload)
values (1, 'other app', '{"keep": true}'), (2, 'untouched', '{"n": 7}');

-- A little existing data, so the additive checks see rows survive.
insert into setlists (id, name, client_id)
values ('0d000000-0000-4000-8000-000000000001', 'Existing set', '11111111-1111-4111-8111-111111111111');
insert into setlist_tracks (setlist_id, spotify_id, position)
values ('0d000000-0000-4000-8000-000000000001', 'sp-existing', 1);
insert into favorites (client_id, spotify_id, name)
values ('11111111-1111-4111-8111-111111111111', 'sp-existing', 'Existing favorite');

-- These tables predate Supabase's Oct 30, 2026 switch, so they kept the old
-- default grants (bootstrap.sql no longer grants new tables).
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
