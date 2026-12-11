-- Mashup ideas (Phase 16, the phases 10–18 track).
--
-- Adds:
--   * public.mashup_ideas   a vocal over an instrumental, saved from the
--                           mashup finder to a gig, a saved set, or both: the
--                           two tracks (title, artist, BPM, key, which part
--                           each one gives), the key shift for the vocal and
--                           a note.
-- Add-only: one new table, its indexes and its policy. Nothing existing is
-- altered.
--
-- Access model: as in the cycle migrations (20261209020000_cycle_gigs.sql).
-- Server routes use the service key and filter by client_id; RLS (anon +
-- authenticated, scoped to the x-client-id header) is defense in depth, and
-- the policy only lets an idea point at the caller's own gig and set.

create table if not exists public.mashup_ideas (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  gig_id uuid references public.gigs (id) on delete cascade,
  setlist_id uuid references public.setlists (id) on delete cascade,
  -- { spotify_id, title, artist, bpm, camelot, image, part }, shaped by the
  -- app (lib/mashups/model.ts). `part` is what the track gives: 'acapella',
  -- 'vocal_mix', 'vocal_track', 'instrumental', 'tool', 'dub' or
  -- 'instrumental_track'.
  instrumental jsonb not null check (jsonb_typeof(instrumental) = 'object'),
  vocal jsonb not null check (jsonb_typeof(vocal) = 'object'),
  -- Semitones to pitch the vocal (key lock on); null when none is needed.
  key_shift smallint check (key_shift is null or (key_shift between -6 and 6 and key_shift <> 0)),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  constraint mashup_ideas_saved_somewhere check (gig_id is not null or setlist_id is not null)
);

comment on table public.mashup_ideas is
  'Mashup ideas (Phase 16): a vocal over an instrumental, saved to a gig or a saved set. Per visitor by client_id; RLS on.';

create index if not exists mashup_ideas_client_created_idx on public.mashup_ideas (client_id, created_at desc);
create index if not exists mashup_ideas_gig_id_idx on public.mashup_ideas (gig_id);
create index if not exists mashup_ideas_setlist_id_idx on public.mashup_ideas (setlist_id);

alter table public.mashup_ideas enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'mashup_ideas' and policyname = 'mashup_ideas_visitor'
  ) then
    create policy mashup_ideas_visitor on public.mashup_ideas
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and (gig_id is null or exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id()))
        and (setlist_id is null or exists (select 1 from public.setlists s where s.id = setlist_id and s.client_id = public.mixinkey_client_id()))
      );
  end if;
end $$;
