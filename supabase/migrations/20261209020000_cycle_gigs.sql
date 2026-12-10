-- DJ set cycle, part 1 of 4: the gig (Phase 1).
--
-- Adds:
--   * public.mixinkey_client_id()      the caller's visitor id, from the
--                                      PostgREST `x-client-id` request header
--   * public.mixinkey_set_updated_at() trigger function for updated_at columns
--   * public.gigs                      the core object of Dig → Plan → Prep →
--                                      Perform → Review
--   * public.setlists.gig_id           new nullable column linking a saved set
--                                      to its gig (on delete set null)
-- Add-only: nothing existing is altered or dropped. The one change to an
-- existing table is the new nullable `setlists.gig_id` column and its index.
--
-- Access model (all four cycle migrations):
--   * The app's server routes use the secret (service-role) key, which
--     bypasses RLS, and always filter by the visitor's client_id themselves
--     (`readVisitorClientId` in lib/visitor-id.ts).
--   * RLS is defense in depth for anon-key access: every new table has RLS on
--     and one policy for anon + authenticated that only matches rows whose
--     client_id equals the `x-client-id` request header. No header, no rows.
--   * Read-only sharing never goes through table policies: public.shared_gig()
--     (part 4) is the only share read path.
--
-- Extensibility: Phase 13 (venue memory, the phases 10–18 track) adds a
-- nullable `venue_id`; Phase 14 (public gigs feed) adds its own publish
-- columns. Both are add-only columns on this table.

create or replace function public.mixinkey_client_id()
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(
    trim(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-client-id', '')),
    ''
  )
$$;

comment on function public.mixinkey_client_id() is
  'The visitor id from the x-client-id request header (PostgREST request.headers), or null. Used by the cycle tables'' RLS policies.';

create or replace function public.mixinkey_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create table if not exists public.gigs (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  name text not null check (char_length(name) between 1 and 200),
  brief text not null default '',
  -- Brief settings (Krate's GigSettings keys plus `popularity`), shaped by the app.
  brief_settings jsonb not null default '{}'::jsonb,
  gig_date date,
  start_time time,
  end_time time,
  peak_time time,
  -- IANA zone the times are in, e.g. 'America/Los_Angeles'.
  timezone text,
  venue_notes text,
  vibe_notes text,
  status text not null default 'digging'
    check (status in ('digging', 'planned', 'prepped', 'played', 'reviewed')),
  -- The pool is in set order (Krate's `ordered`).
  pool_ordered boolean not null default false,
  -- A bench refill is in flight.
  refilling boolean not null default false,
  -- Prep checklist state (Phase 4): owned tracks, export done, acknowledged transitions.
  prep jsonb not null default '{}'::jsonb,
  review_rating smallint check (review_rating between 1 and 5),
  review_notes text,
  reviewed_at timestamptz,
  -- SoundCloud/Mixcloud recording of the set (Phase 6 tracklist page).
  mix_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.gigs is
  'DJ set cycle: one gig (brief, date, times, notes, status digging → planned → prepped → played → reviewed). Per visitor by client_id; RLS on.';

create index if not exists gigs_client_id_created_at_idx on public.gigs (client_id, created_at desc);

create or replace trigger gigs_set_updated_at
  before update on public.gigs
  for each row execute function public.mixinkey_set_updated_at();

alter table public.gigs enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'gigs' and policyname = 'gigs_visitor'
  ) then
    create policy gigs_visitor on public.gigs
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (client_id = public.mixinkey_client_id());
  end if;
end $$;

-- A saved set can belong to a gig. Existing rows stay unlinked (null).
alter table public.setlists
  add column if not exists gig_id uuid references public.gigs (id) on delete set null;

create index if not exists setlists_gig_id_idx on public.setlists (gig_id);
