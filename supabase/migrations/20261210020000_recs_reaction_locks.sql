-- Recommendation engine: one 🔥/🧊 change at a time per visitor and track.
-- Add-only: one new table; touches nothing else.
--
-- lib/recs/personal.ts (recordReaction) takes a short lease here before it
-- reads the standing reaction, writes track_reactions and updates the learned
-- taste in taste_profiles. Without it, two requests at once (a double tap, two
-- tabs) can both see no reaction, both record a 🔥 and both learn from it; a
-- later take-back then undoes only one. The primary key lets one request hold
-- the lease; the other waits and then sees the first one's reaction. A lease
-- left by a request that died expires after a few seconds.
--
-- Only the server reads and writes it, with the secret key (which bypasses
-- RLS). RLS is on with no policies, so the anon and authenticated roles can't
-- read or write it. Without this migration reactions are saved as before,
-- without the lease.

create table if not exists public.recs_reaction_locks (
  client_id text not null,
  spotify_id text not null,
  token uuid not null,                  -- the holder's; only it releases the lease
  expires_at timestamptz not null,      -- after this, another request may take it over
  primary key (client_id, spotify_id)
);

comment on table public.recs_reaction_locks is
  'Recommendation engine: short leases that serialize 🔥/🧊 changes per visitor and track. Server-only; RLS on, no policies.';

alter table public.recs_reaction_locks enable row level security;
