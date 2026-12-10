-- DJ set cycle, part 3 of 4: Perform (Phase 1 schema for Phases 5, 6, 10 and 12).
--
-- Adds:
--   * public.perform_sessions  one Perform or Chill session, optionally for a
--                              gig and a saved set, with the plan it started from
--   * public.perform_events    the timed perform log: track started, skipped,
--                              swapped, off-plan, transitions, requests accepted,
--                              crowd reactions, controller events (Phase 10's
--                              PerformEvent maps onto it)
--   * public.guest_requests    QR guest requests during a session and
--                              collaborative party-playlist adds before a gig
-- Add-only: creates new tables; touches nothing existing.
--
-- Access model: as in part 1. Server routes use the service key and filter by
-- client_id; RLS (anon + authenticated, scoped to the x-client-id header) is
-- defense in depth, and rows that hang off a gig or session also need that
-- gig/session to belong to the caller. Guests never write these tables
-- directly: the public request route validates, rate-limits and writes with
-- the service key under the DJ's client_id. Crowd screens read through share
-- tokens (part 4), never these policies.

create table if not exists public.perform_sessions (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  -- Null for a Chill session with no gig.
  gig_id uuid references public.gigs (id) on delete cascade,
  -- The saved set it was started from, if any.
  setlist_id uuid references public.setlists (id) on delete set null,
  mode text not null default 'perform' check (mode in ('perform', 'chill')),
  status text not null default 'live' check (status in ('live', 'paused', 'ended')),
  -- Snapshot of the planned set (shared tracks, in order) at start.
  plan jsonb not null default '[]'::jsonb,
  -- Visualizer preset, photosensitive-safe mode, what the crowd screen shows, …
  settings jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.perform_sessions is
  'DJ set cycle: a Perform or Chill session and the plan it started from. Per visitor by client_id; RLS on (gig must be the caller''s).';

create index if not exists perform_sessions_client_id_started_at_idx
  on public.perform_sessions (client_id, started_at desc);
create index if not exists perform_sessions_gig_id_idx on public.perform_sessions (gig_id);
create index if not exists perform_sessions_setlist_id_idx on public.perform_sessions (setlist_id);

create or replace trigger perform_sessions_set_updated_at
  before update on public.perform_sessions
  for each row execute function public.mixinkey_set_updated_at();

alter table public.perform_sessions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'perform_sessions' and policyname = 'perform_sessions_visitor'
  ) then
    create policy perform_sessions_visitor on public.perform_sessions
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

create table if not exists public.perform_events (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  session_id uuid not null references public.perform_sessions (id) on delete cascade,
  -- snake_case event type: track_loaded, track_started, transition_started,
  -- now_playing_changed, transition_ended, track_stopped (Phase 10), skipped,
  -- swapped, off_plan, request_accepted, crowd_reaction, …
  type text not null check (type ~ '^[a-z][a-z0-9_]*$'),
  at timestamptz not null default now(),
  -- Set position (0-based) the event is about, and the one it replaced.
  position integer,
  from_position integer,
  deck smallint check (deck between 1 and 4),
  -- controller, manual, auto, crowd, import, …
  source text not null default 'manual' check (source ~ '^[a-z][a-z0-9_]*$'),
  confidence real check (confidence between 0 and 1),
  spotify_id text,
  -- Snapshot of the shared track the event is about.
  track jsonb,
  -- Anything else (reaction emoji, request id, BPM at the time, …).
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.perform_events is
  'DJ set cycle: the timed perform log of a session. Per visitor by client_id; RLS on (session must be the caller''s).';

create index if not exists perform_events_client_id_idx on public.perform_events (client_id);
create index if not exists perform_events_session_id_at_idx on public.perform_events (session_id, at);

alter table public.perform_events enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'perform_events' and policyname = 'perform_events_visitor'
  ) then
    create policy perform_events_visitor on public.perform_events
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and exists (
          select 1 from public.perform_sessions s
           where s.id = session_id and s.client_id = public.mixinkey_client_id()
        )
      );
  end if;
end $$;

create table if not exists public.guest_requests (
  id uuid primary key default gen_random_uuid(),
  -- The DJ's visitor id (the owner), not the guest's.
  client_id text not null,
  session_id uuid references public.perform_sessions (id) on delete cascade,
  gig_id uuid references public.gigs (id) on delete cascade,
  -- request = during a session (QR); collab = party-playlist add before the gig.
  kind text not null default 'request' check (kind in ('request', 'collab')),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'dismissed', 'played')),
  spotify_id text,
  title text not null,
  artist text not null,
  track jsonb,
  guest_name text check (char_length(guest_name) <= 60),
  message text check (char_length(message) <= 280),
  -- Salted hash used for rate limiting; never a raw IP.
  guest_fingerprint text,
  -- Compatibility with what's playing and the remaining set, and its breakdown.
  score real,
  score_detail jsonb,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (session_id is not null or gig_id is not null)
);

comment on table public.guest_requests is
  'DJ set cycle: guest requests (QR, during a session) and collaborative playlist adds (before a gig). Owned by the DJ''s client_id; RLS on.';

create index if not exists guest_requests_client_id_created_at_idx
  on public.guest_requests (client_id, created_at desc);
create index if not exists guest_requests_session_id_idx on public.guest_requests (session_id);
create index if not exists guest_requests_gig_id_idx on public.guest_requests (gig_id);

alter table public.guest_requests enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'guest_requests' and policyname = 'guest_requests_visitor'
  ) then
    create policy guest_requests_visitor on public.guest_requests
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and (
          session_id is null
          or exists (
            select 1 from public.perform_sessions s
             where s.id = session_id and s.client_id = public.mixinkey_client_id()
          )
        )
        and (
          gig_id is null
          or exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
        )
      );
  end if;
end $$;
