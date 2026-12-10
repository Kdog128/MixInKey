-- Recommendation engine: DJ-set tracklists, web-research cache and AI usage caps.
-- Add-only: three new tables and one function; touches nothing else.
--
-- Only the server reads and writes these, with the secret key (which bypasses
-- RLS). RLS is on with no policies, so the anon and authenticated roles can't
-- read or write them. Without this migration the app keeps the same data in
-- memory per instance (lib/recs/set-store.ts, scan-cache.ts, ai/usage.ts).

-- Public DJ-set tracklists (researched or pasted), found by any track in them.
create table if not exists public.dj_sets (
  url text primary key,                 -- source tracklist; cards link back to it ("pasted:<hash>" for pasted text)
  title text not null,
  dj text,
  played_on date,
  notability real not null default 0.5 check (notability between 0 and 1),
  origin text not null check (origin in ('research', 'pasted')),
  tracks jsonb not null,                -- [{title, artist}] in play order
  track_keys text[] not null,           -- songKeys() of every track (lib/recs/sets.ts)
  added_at timestamptz not null default now(),
  expires_at timestamptz                -- researched sets refresh after 30 days; pasted sets don't expire
);

comment on table public.dj_sets is
  'Recommendation engine: public DJ-set tracklists for the Played-in-sets source. Server-only; RLS on, no policies.';

create index if not exists dj_sets_track_keys_idx on public.dj_sets using gin (track_keys);

alter table public.dj_sets enable row level security;

-- Cached web research (DJ-set searches, Beatport charts and releases), 7-30 day expiry.
create table if not exists public.recs_research_cache (
  cache_key text primary key,
  kind text not null,                   -- set_research | beatport_charts | beatport_release
  source text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

comment on table public.recs_research_cache is
  'Recommendation engine: cached web-research results. Server-only; RLS on, no policies.';

create index if not exists recs_research_cache_expires_at_idx on public.recs_research_cache (expires_at);

alter table public.recs_research_cache enable row level security;

-- Daily run counters for paid AI calls (research, and the agent in a later part).
create table if not exists public.recs_ai_usage (
  day date not null,
  scope text not null,                  -- 'research', 'agent:global', 'agent:visitor:<sha256>', 'paste:<sha256>'
  runs integer not null default 0,
  primary key (day, scope)
);

comment on table public.recs_ai_usage is
  'Recommendation engine: daily AI usage counters for cost caps. Server-only; RLS on, no policies.';

alter table public.recs_ai_usage enable row level security;

-- Count one run for p_scope today if it is under p_cap. Returns false once the cap is reached.
create or replace function public.recs_ai_take_run(p_scope text, p_cap integer)
returns boolean
language sql
security invoker
set search_path = public
as $$
  with taken as (
    insert into public.recs_ai_usage as u (day, scope, runs)
    select current_date, p_scope, 1
    where p_cap > 0
    on conflict (day, scope) do update
      set runs = u.runs + 1
      where u.runs < p_cap
    returning runs
  )
  select exists (select 1 from taken);
$$;

revoke all on function public.recs_ai_take_run(text, integer) from public, anon, authenticated;
grant execute on function public.recs_ai_take_run(text, integer) to service_role;
