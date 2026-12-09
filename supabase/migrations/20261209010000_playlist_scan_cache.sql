-- Playlist scans for the recommendation engine's co-occurrence source
-- (lib/recs/scan-cache.ts). Add-only: creates one new table, touches nothing else.
--
-- Rows are public catalog data (playlist search results and playlist track
-- lists from Spotify or Deezer), keyed by source and id, with an expiry.
-- The signed-in DJ's own playlists are never stored here.
--
-- Only the server writes and reads this table, with the secret key (which
-- bypasses RLS). RLS is on with no policies, so the anon and authenticated
-- roles can't read or write it.

create table if not exists public.playlist_scan_cache (
  cache_key text primary key,
  kind text not null check (kind in ('playlist_search', 'playlist_tracks')),
  source text not null check (source in ('spotify', 'deezer')),
  result jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

comment on table public.playlist_scan_cache is
  'Recommendation engine: cached public playlist searches and track lists (Spotify/Deezer). Server-only; RLS on, no policies.';

create index if not exists playlist_scan_cache_expires_at_idx
  on public.playlist_scan_cache (expires_at);

alter table public.playlist_scan_cache enable row level security;
