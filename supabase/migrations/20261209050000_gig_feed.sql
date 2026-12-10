-- Public gigs feed (Phase 14, the phases 10–18 track).
--
-- Adds:
--   * public.gig_feeds         one feed per visitor: the unguessable token in
--                              its public URLs (/feeds/<token>/gigs.json and
--                              .ics) and the name it's published under
--   * public.gig_publications  one row per gig the visitor made public, with
--                              the fields only the feed shows (public venue,
--                              whether to show set times, flyer and tracklist
--                              links). No row, not in the feed.
-- Add-only: two new tables; nothing existing is altered. Publishing lives in
-- its own table rather than in new `gigs` columns, so the gig pages keep
-- working on a database where this migration hasn't been applied yet.
--
-- Access model (as in the cycle migrations, 20261209020000_cycle_gigs.sql):
--   * The app's server routes use the secret (service-role) key and filter by
--     the visitor's client_id themselves. The public feed route looks the
--     token up the same way and returns only published gigs and the fields
--     listed above, never client ids, briefs or notes.
--   * RLS is defense in depth for anon-key access: one policy per table for
--     anon + authenticated, scoped to the `x-client-id` request header. There
--     is no anon read path through a token.

create table if not exists public.gig_feeds (
  client_id text primary key,
  -- URL-safe random string made by the server (at least 128 bits). A new
  -- link replaces it, and the old URLs stop working.
  token text not null unique check (char_length(token) >= 22),
  -- Shown as the feed's and calendar's name, e.g. 'DJ KYN'.
  title text not null default '' check (char_length(title) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.gig_feeds is
  'Public gigs feed (Phase 14): one per visitor, with the token in its public URLs. RLS on; the feed route reads it with the service key.';

create or replace trigger gig_feeds_set_updated_at
  before update on public.gig_feeds
  for each row execute function public.mixinkey_set_updated_at();

alter table public.gig_feeds enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'gig_feeds' and policyname = 'gig_feeds_visitor'
  ) then
    create policy gig_feeds_visitor on public.gig_feeds
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (client_id = public.mixinkey_client_id());
  end if;
end $$;

create table if not exists public.gig_publications (
  gig_id uuid primary key references public.gigs (id) on delete cascade,
  client_id text not null,
  -- The venue as the public should see it (gigs.venue_notes stay private).
  venue text check (venue is null or char_length(venue) between 1 and 200),
  -- false: the feed shows the date only.
  show_times boolean not null default true,
  flyer_url text check (flyer_url is null or (char_length(flyer_url) <= 2000 and flyer_url ~ '^https?://')),
  -- A tracklist link pasted after the show. A live `tracklist` share token
  -- for the gig (Phase 6's page) takes precedence.
  tracklist_url text check (tracklist_url is null or (char_length(tracklist_url) <= 2000 and tracklist_url ~ '^https?://')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.gig_publications is
  'Public gigs feed (Phase 14): the gigs a visitor made public and the fields the feed shows. RLS on.';

create index if not exists gig_publications_client_id_idx on public.gig_publications (client_id);

create or replace trigger gig_publications_set_updated_at
  before update on public.gig_publications
  for each row execute function public.mixinkey_set_updated_at();

alter table public.gig_publications enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'gig_publications' and policyname = 'gig_publications_visitor'
  ) then
    create policy gig_publications_visitor on public.gig_publications
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
      );
  end if;
end $$;
