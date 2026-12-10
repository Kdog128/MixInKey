-- DJ set cycle, part 2 of 4: Dig (Phase 1 schema for Phases 2 and 6).
--
-- Adds:
--   * public.gig_pool_tracks   a gig's pool (Krate's 50), in set order
--   * public.gig_bench_tracks  replacement candidates, ranked
--   * public.track_reactions   🔥 / 👍 / 👎 / 🧊 and later landed / graveyard
--                              reactions; the source of truth for learned taste
--   * public.taste_profiles    one row per visitor: quiz answers, learned
--                              signals, export settings
--   * public.research_runs     durable research jobs with a lease + heartbeat,
--                              plus claim_research_run() and
--                              heartbeat_research_run() for the worker
--                              (service role only)
-- Add-only: creates new tables and functions; touches nothing existing.
--
-- Access model: as in part 1. Server routes use the service key and filter by
-- client_id; RLS (anon + authenticated, scoped to the x-client-id header) is
-- defense in depth. Rows that hang off a gig also need that gig to belong to
-- the caller on insert/update, so one visitor can't attach rows to another's
-- gig. Share reads go through public.shared_gig() (part 4), never these
-- policies.
--
-- Track columns follow the shared track model (lib/track.ts): energy and
-- danceability are 0–1 like the providers report them (Krate's 1–10 energy is
-- stored divided by 10); `sources` is a JSON array of {label, url, kind}
-- (kind 'web' or 'provider'); `provider_data` keeps raw per-provider readings.

-- ─── Pool and bench ─────────────────────────────────────────────────────────

create table if not exists public.gig_pool_tracks (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  gig_id uuid not null references public.gigs (id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  spotify_id text,
  isrc text,
  title text not null,
  artist text not null,
  -- Version, e.g. 'Extended Mix' or 'A-Trak Remix'.
  mix text,
  album text,
  bpm numeric(6, 2) check (bpm > 0 and bpm < 400),
  musical_key text,
  camelot text check (camelot ~ '^(1[0-2]|[1-9])[AB]$'),
  energy real check (energy between 0 and 1),
  danceability real check (danceability between 0 and 1),
  genres text[] not null default '{}',
  year smallint,
  release_date text,
  duration_ms integer check (duration_ms >= 0),
  popularity smallint check (popularity between 0 and 100),
  artwork_url text,
  preview_url text,
  preview_provider text,
  sources jsonb not null default '[]'::jsonb,
  provider_data jsonb not null default '{}'::jsonb,
  confidence text check (confidence in ('high', 'medium', 'low')),
  confidence_score real check (confidence_score between 0 and 1),
  -- One line on why it fits the brief.
  reason text,
  -- Confidence tooltip text.
  note text,
  -- "Deliberately outside your usual taste, still fits the brief."
  is_wildcard boolean not null default false,
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gig_id, spotify_id)
);

create table if not exists public.gig_bench_tracks (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  gig_id uuid not null references public.gigs (id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  spotify_id text,
  isrc text,
  title text not null,
  artist text not null,
  mix text,
  album text,
  bpm numeric(6, 2) check (bpm > 0 and bpm < 400),
  musical_key text,
  camelot text check (camelot ~ '^(1[0-2]|[1-9])[AB]$'),
  energy real check (energy between 0 and 1),
  danceability real check (danceability between 0 and 1),
  genres text[] not null default '{}',
  year smallint,
  release_date text,
  duration_ms integer check (duration_ms >= 0),
  popularity smallint check (popularity between 0 and 100),
  artwork_url text,
  preview_url text,
  preview_provider text,
  sources jsonb not null default '[]'::jsonb,
  provider_data jsonb not null default '{}'::jsonb,
  confidence text check (confidence in ('high', 'medium', 'low')),
  confidence_score real check (confidence_score between 0 and 1),
  reason text,
  note text,
  is_wildcard boolean not null default false,
  -- Ranking from the recommendation engine (getRecommendations) or research.
  rank_score real,
  rank_reason text,
  -- Where the candidate came from, e.g. 'research', 'recs', 'refill', 'demoted'.
  origin text not null default 'research' check (origin ~ '^[a-z][a-z0-9_]*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gig_id, spotify_id)
);

comment on table public.gig_pool_tracks is
  'DJ set cycle: a gig''s track pool, in order. Per visitor by client_id; RLS on (gig must be the caller''s).';
comment on table public.gig_bench_tracks is
  'DJ set cycle: a gig''s bench of replacement candidates, ranked. Per visitor by client_id; RLS on (gig must be the caller''s).';

create index if not exists gig_pool_tracks_client_id_idx on public.gig_pool_tracks (client_id);
create index if not exists gig_pool_tracks_gig_id_position_idx on public.gig_pool_tracks (gig_id, position);
create index if not exists gig_bench_tracks_client_id_idx on public.gig_bench_tracks (client_id);
create index if not exists gig_bench_tracks_gig_id_position_idx on public.gig_bench_tracks (gig_id, position);

create or replace trigger gig_pool_tracks_set_updated_at
  before update on public.gig_pool_tracks
  for each row execute function public.mixinkey_set_updated_at();
create or replace trigger gig_bench_tracks_set_updated_at
  before update on public.gig_bench_tracks
  for each row execute function public.mixinkey_set_updated_at();

alter table public.gig_pool_tracks enable row level security;
alter table public.gig_bench_tracks enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'gig_pool_tracks' and policyname = 'gig_pool_tracks_visitor'
  ) then
    create policy gig_pool_tracks_visitor on public.gig_pool_tracks
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'gig_bench_tracks' and policyname = 'gig_bench_tracks_visitor'
  ) then
    create policy gig_bench_tracks_visitor on public.gig_bench_tracks
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
      );
  end if;
end $$;

-- ─── Reactions ──────────────────────────────────────────────────────────────

create table if not exists public.track_reactions (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  -- The gig the reaction was made in; reactions outlive a deleted gig so
  -- learned taste survives (null = made outside a gig, e.g. a track card).
  gig_id uuid references public.gigs (id) on delete set null,
  -- Where it was made: dig, plan, perform, review, graveyard, …
  context text not null default 'dig' check (context ~ '^[a-z][a-z0-9_]*$'),
  -- dig/plan: fire | keep | skip | ice; review "landed": fire | up | down;
  -- graveyard lists: never | always.
  reaction text not null
    check (reaction in ('fire', 'keep', 'skip', 'ice', 'up', 'down', 'never', 'always')),
  spotify_id text,
  -- Normalized artist + title for dedupe across sources (lib/recs/normalize trackKey).
  track_key text,
  title text not null,
  artist text not null,
  -- Snapshot of the shared track at reaction time.
  track jsonb not null default '{}'::jsonb,
  note text,
  created_at timestamptz not null default now()
);

comment on table public.track_reactions is
  'DJ set cycle: every reaction a visitor makes on a track (append-only history; the latest per track wins). Per visitor by client_id; RLS on.';

create index if not exists track_reactions_client_id_created_at_idx
  on public.track_reactions (client_id, created_at desc);
create index if not exists track_reactions_gig_id_idx on public.track_reactions (gig_id);
create index if not exists track_reactions_client_id_spotify_id_idx
  on public.track_reactions (client_id, spotify_id);

alter table public.track_reactions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'track_reactions' and policyname = 'track_reactions_visitor'
  ) then
    create policy track_reactions_visitor on public.track_reactions
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and (
          gig_id is null
          or exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
        )
      );
  end if;
end $$;

-- ─── Taste profile ──────────────────────────────────────────────────────────

create table if not exists public.taste_profiles (
  client_id text primary key,
  -- Quiz answers: { "q1": "a" | "b", … "q10": … }.
  answers jsonb not null default '{}'::jsonb,
  -- Derived from track_reactions and reviews; resettable.
  learned jsonb not null default '{"artists": {}, "styles": {}, "notes": []}'::jsonb,
  -- Rekordbox export settings (Phase 4): DJ name, library folder, filename pattern.
  export_settings jsonb not null default '{}'::jsonb,
  quiz_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.taste_profiles is
  'DJ set cycle: one taste profile per visitor (quiz answers, learned signals, export settings). RLS on.';

create or replace trigger taste_profiles_set_updated_at
  before update on public.taste_profiles
  for each row execute function public.mixinkey_set_updated_at();

alter table public.taste_profiles enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'taste_profiles' and policyname = 'taste_profiles_visitor'
  ) then
    create policy taste_profiles_visitor on public.taste_profiles
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (client_id = public.mixinkey_client_id());
  end if;
end $$;

-- ─── Research runs (durable jobs) ───────────────────────────────────────────
--
-- One row per research pass over a gig (first dig, re-dig, bench refill).
-- A worker route claims a queued run (or one whose lease expired) with
-- claim_research_run(), heartbeats while it works, appends log lines and
-- writes pool/bench rows as each candidate verifies. If the worker dies, the
-- lease lapses and the next claim resumes the run from what it saved.

create table if not exists public.research_runs (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  gig_id uuid not null references public.gigs (id) on delete cascade,
  -- dig, redig, refill, …
  kind text not null default 'dig' check (kind ~ '^[a-z][a-z0-9_]*$'),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  -- Human-readable progress line, e.g. 'Checking BPM and key (12 of 31)'.
  stage text not null default '',
  -- Log lines: [{ "at": ISO time, "level": "info" | "warn" | "error", "message": … }].
  log jsonb not null default '[]'::jsonb,
  -- { "candidates", "verified", "pool", "bench", "rejected", … }.
  counts jsonb not null default '{}'::jsonb,
  -- What the run was asked: brief, settings, taste snapshot, seeds.
  input jsonb not null default '{}'::jsonb,
  -- Hash of the normalized brief, for result caching across runs.
  brief_hash text,
  notes text,
  -- Machine-readable failure: no_key, cap_visitor, cap_global, nothing_verified, provider_timeout, …
  error_code text,
  error text,
  attempts integer not null default 0,
  lease_owner text,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.research_runs is
  'DJ set cycle: durable research jobs for a gig (status, stage, log, counts, error, lease + heartbeat). Per visitor by client_id; RLS on.';

create index if not exists research_runs_client_id_created_at_idx
  on public.research_runs (client_id, created_at desc);
create index if not exists research_runs_gig_id_idx on public.research_runs (gig_id);
create index if not exists research_runs_claimable_idx
  on public.research_runs (created_at)
  where status in ('queued', 'running');
create index if not exists research_runs_brief_hash_idx
  on public.research_runs (brief_hash)
  where status = 'succeeded';

create or replace trigger research_runs_set_updated_at
  before update on public.research_runs
  for each row execute function public.mixinkey_set_updated_at();

alter table public.research_runs enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'research_runs' and policyname = 'research_runs_visitor'
  ) then
    create policy research_runs_visitor on public.research_runs
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
      );
  end if;
end $$;

-- Claims the oldest queued run, or a running one whose lease expired (or the
-- given run, if claimable), for `p_worker` for `p_lease_seconds` (5–900).
-- Returns the claimed row, or no row. Concurrent workers never get the same
-- run (FOR UPDATE SKIP LOCKED). Service role only.
create or replace function public.claim_research_run(
  p_worker text,
  p_lease_seconds integer default 60,
  p_run_id uuid default null
)
returns setof public.research_runs
language sql
volatile
set search_path = ''
as $$
  update public.research_runs r
     set status = 'running',
         lease_owner = p_worker,
         lease_expires_at = now() + make_interval(secs => greatest(5, least(coalesce(p_lease_seconds, 60), 900))),
         heartbeat_at = now(),
         started_at = coalesce(r.started_at, now()),
         attempts = r.attempts + 1
   where r.id = (
     select c.id
       from public.research_runs c
      where (p_run_id is null or c.id = p_run_id)
        and (c.status = 'queued' or (c.status = 'running' and c.lease_expires_at < now()))
      order by c.created_at
      limit 1
      for update skip locked
   )
  returning r.*
$$;

-- Extends the lease while `p_worker` still holds it. False means the lease
-- was lost (expired and claimed by another worker, or the run finished).
create or replace function public.heartbeat_research_run(
  p_run_id uuid,
  p_worker text,
  p_lease_seconds integer default 60
)
returns boolean
language sql
volatile
set search_path = ''
as $$
  with touched as (
    update public.research_runs
       set heartbeat_at = now(),
           lease_expires_at = now() + make_interval(secs => greatest(5, least(coalesce(p_lease_seconds, 60), 900)))
     where id = p_run_id
       and status = 'running'
       and lease_owner = p_worker
    returning 1
  )
  select exists (select 1 from touched)
$$;

revoke all on function public.claim_research_run(text, integer, uuid) from public, anon, authenticated;
revoke all on function public.heartbeat_research_run(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_research_run(text, integer, uuid) to service_role;
grant execute on function public.heartbeat_research_run(uuid, text, integer) to service_role;
