-- Venue memory (Phase 13, the phases 10–18 track).
--
-- Adds:
--   * public.venues            a visitor's venues: name, city, room size,
--                              typical crowd, usual set times, residency, and
--                              the DJ's own read of the room (`profile`).
--                              What reviewed gigs taught is computed from the
--                              perform log and reactions when it's read, so it
--                              is never stale and isn't stored here.
--   * public.gigs.venue_id     new nullable column: the gig's venue (on delete
--                              set null), as the Phase 1 migration reserved
--   * gigs_venue_same_client   trigger: a gig can only point at a venue of the
--                              same visitor (the gigs policy can't check it,
--                              and adding a policy there would be an edit)
-- Add-only: one new table, one new nullable column, its index and a trigger.
-- The gig pages never select venue_id, so they keep working on a database
-- where this migration hasn't been applied yet.
--
-- Access model: as in the cycle migrations (20261209020000_cycle_gigs.sql).
-- Server routes use the service key and filter by client_id; RLS (anon +
-- authenticated, scoped to the x-client-id header) is defense in depth.

create table if not exists public.venues (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  name text not null check (char_length(name) between 1 and 200),
  city text check (city is null or char_length(city) between 1 and 100),
  -- Capacity of the room the DJ plays, in people.
  room_size integer check (room_size is null or room_size between 1 and 100000),
  typical_crowd text not null default '' check (char_length(typical_crowd) <= 2000),
  usual_start time,
  usual_end time,
  -- IANA zone of the usual times, e.g. 'America/Los_Angeles'.
  timezone text,
  residency boolean not null default false,
  -- The DJ's read of the room, shaped by the app (lib/venues/model.ts):
  -- { peak_bpm_min, peak_bpm_max, genres, works, avoid }. It overrides what
  -- reviewed gigs taught, field by field.
  profile jsonb not null default '{}'::jsonb,
  -- Set on the residencies the app seeds ('the-blue-light',
  -- 'question-mark-tavern'), so they're seeded once per visitor.
  seed_key text,
  -- Archived venues are hidden from lists; their gigs keep them.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, seed_key)
);

comment on table public.venues is
  'Venue memory (Phase 13): a visitor''s venues and their own read of each room. Per visitor by client_id; RLS on.';

create index if not exists venues_client_id_name_idx on public.venues (client_id, name);

create or replace trigger venues_set_updated_at
  before update on public.venues
  for each row execute function public.mixinkey_set_updated_at();

alter table public.venues enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'venues' and policyname = 'venues_visitor'
  ) then
    create policy venues_visitor on public.venues
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (client_id = public.mixinkey_client_id());
  end if;
end $$;

alter table public.gigs
  add column if not exists venue_id uuid references public.venues (id) on delete set null;

create index if not exists gigs_venue_id_idx on public.gigs (venue_id);

create or replace function public.mixinkey_gig_venue_same_client()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.venue_id is not null
     and not exists (select 1 from public.venues v where v.id = new.venue_id and v.client_id = new.client_id) then
    raise exception 'venue % does not belong to this visitor', new.venue_id
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;

comment on function public.mixinkey_gig_venue_same_client() is
  'Trigger: a gig''s venue_id must be a venue with the same client_id.';

create or replace trigger gigs_venue_same_client
  before insert or update of venue_id on public.gigs
  for each row execute function public.mixinkey_gig_venue_same_client();
