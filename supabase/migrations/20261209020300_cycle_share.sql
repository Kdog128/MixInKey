-- DJ set cycle, part 4 of 4: read-only share tokens (Phase 1 schema for
-- Phases 2, 5 and 6).
--
-- Adds:
--   * public.share_tokens        revocable, optionally expiring tokens a
--                                visitor creates for a gig (pool, tracklist),
--                                a session (crowd screen, requests) or all of
--                                their data (backup)
--   * public.shared_gig(token)   the read-only share path for a gig's pool:
--                                security definer, stable, returns JSON
--                                without client ids, bench, notes or log
-- Add-only: creates a new table and function; touches nothing existing.
--
-- Access model: as in part 1. The owner manages their tokens through the
-- server routes (service key, filtered by client_id); RLS (anon +
-- authenticated, scoped to the x-client-id header) is defense in depth and
-- stops one visitor minting a token for another's gig or session. A token
-- never opens table access: no policy reads an x-share-token header, and
-- shared_gig() is the only way to read through one. Phase 6 adds similar
-- functions for the tracklist page and backups; Phase 14 attaches tracklist
-- links to its public feed.

create table if not exists public.share_tokens (
  -- URL-safe random string made by the server (at least 128 bits).
  token text primary key check (char_length(token) >= 22),
  client_id text not null,
  gig_id uuid references public.gigs (id) on delete cascade,
  session_id uuid references public.perform_sessions (id) on delete cascade,
  scope text not null check (scope in ('pool', 'tracklist', 'crowd', 'requests', 'collab', 'backup')),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  check (scope = 'backup' or gig_id is not null or session_id is not null)
);

comment on table public.share_tokens is
  'DJ set cycle: read-only share tokens (pool, tracklist, crowd, requests, collab, backup). Per visitor by client_id; RLS on. Reads through a token go via security-definer functions only.';

create index if not exists share_tokens_client_id_idx on public.share_tokens (client_id);
create index if not exists share_tokens_gig_id_idx on public.share_tokens (gig_id);
create index if not exists share_tokens_session_id_idx on public.share_tokens (session_id);

alter table public.share_tokens enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'share_tokens' and policyname = 'share_tokens_visitor'
  ) then
    create policy share_tokens_visitor on public.share_tokens
      for all to anon, authenticated
      using (client_id = public.mixinkey_client_id())
      with check (
        client_id = public.mixinkey_client_id()
        and (
          gig_id is null
          or exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
        )
        and (
          session_id is null
          or exists (
            select 1 from public.perform_sessions s
             where s.id = session_id and s.client_id = public.mixinkey_client_id()
          )
        )
      );
  end if;
end $$;

-- A gig's public view for a live pool or tracklist token, else null:
--   { "scope", "gig": { name, brief, brief_settings, gig_date, start_time,
--     end_time, status, pool_ordered, created_at }, "pool": [ tracks in order ] }
-- No row ids, client ids, bench, venue/vibe notes, prep, review or research log.
create or replace function public.shared_gig(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'scope', t.scope,
    'gig', jsonb_build_object(
      'name', g.name,
      'brief', g.brief,
      'brief_settings', g.brief_settings,
      'gig_date', g.gig_date,
      'start_time', g.start_time,
      'end_time', g.end_time,
      'status', g.status,
      'pool_ordered', g.pool_ordered,
      'created_at', g.created_at
    ),
    'pool', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'position', p.position,
            'spotify_id', p.spotify_id,
            'title', p.title,
            'artist', p.artist,
            'mix', p.mix,
            'album', p.album,
            'bpm', p.bpm,
            'musical_key', p.musical_key,
            'camelot', p.camelot,
            'energy', p.energy,
            'danceability', p.danceability,
            'genres', p.genres,
            'year', p.year,
            'release_date', p.release_date,
            'duration_ms', p.duration_ms,
            'artwork_url', p.artwork_url,
            'preview_url', p.preview_url,
            'sources', p.sources,
            'confidence', p.confidence,
            'reason', p.reason,
            'is_wildcard', p.is_wildcard
          )
          order by p.position, p.created_at
        )
        from public.gig_pool_tracks p
        where p.gig_id = g.id and p.client_id = g.client_id
      ),
      '[]'::jsonb
    )
  )
  from public.share_tokens t
  join public.gigs g on g.id = t.gig_id and g.client_id = t.client_id
  where t.token = p_token
    and t.scope in ('pool', 'tracklist')
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
$$;

comment on function public.shared_gig(text) is
  'Read-only share view of a gig and its pool for a live pool/tracklist token, else null. Security definer; exposes no client ids.';

revoke all on function public.shared_gig(text) from public;
grant execute on function public.shared_gig(text) to anon, authenticated, service_role;
