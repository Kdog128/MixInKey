-- Phase 8 (Hardening): two access fixes from review.
--
-- Changes:
--   * public.shared_gig(token)          replaced, same signature and `returns
--                                       jsonb`: answers only for a live
--                                       **pool** token. Before, a `tracklist`
--                                       token also opened the gig's pool when
--                                       the function was called directly with
--                                       the anon key (the API never did that:
--                                       lib/review/share-store.ts reads a
--                                       tracklist token through
--                                       shared_tracklist(), whose scope check
--                                       was already strict). Grants unchanged.
--   * public.mixinkey_owns_setlist(id)  security definer: whether a saved set
--                                       belongs to the caller's x-client-id
--                                       (`setlists` predates this schema and
--                                       its own RLS is unknown, so a policy
--                                       can't select from it as anon)
--   * perform_sessions_own_setlist_insert / _update
--                                       restrictive policies: through the anon
--                                       or authenticated key a session may only
--                                       name one of the caller's own saved sets
--                                       (the routes already check it with the
--                                       service key in lib/perform/store.ts)
-- Add-only otherwise: no table, column or existing policy changes. Apply after
-- 20261209040000_review_share.sql (shared_tracklist must exist: a tracklist
-- token no longer falls back to shared_gig).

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
    and t.scope = 'pool'
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > now())
$$;

comment on function public.shared_gig(text) is
  'Read-only share view of a gig and its pool for a live pool token, else null (tracklist tokens use shared_tracklist). Security definer; exposes no client ids.';

revoke all on function public.shared_gig(text) from public;
grant execute on function public.shared_gig(text) to anon, authenticated, service_role;

create or replace function public.mixinkey_owns_setlist(p_setlist_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.setlists s
     where s.id = p_setlist_id
       and s.client_id = public.mixinkey_client_id()
  )
$$;

comment on function public.mixinkey_owns_setlist(uuid) is
  'Whether a saved set belongs to the caller''s x-client-id. Security definer so RLS policies can ask without reading setlists as anon.';

revoke all on function public.mixinkey_owns_setlist(uuid) from public;
grant execute on function public.mixinkey_owns_setlist(uuid) to anon, authenticated, service_role;

drop policy if exists perform_sessions_own_setlist_insert on public.perform_sessions;
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'perform_sessions' and policyname = 'perform_sessions_own_setlist_insert'
  ) then
    create policy perform_sessions_own_setlist_insert on public.perform_sessions
      as restrictive
      for insert to anon, authenticated
      with check (setlist_id is null or public.mixinkey_owns_setlist(setlist_id));
  end if;
end $$;

drop policy if exists perform_sessions_own_setlist_update on public.perform_sessions;
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'perform_sessions' and policyname = 'perform_sessions_own_setlist_update'
  ) then
    create policy perform_sessions_own_setlist_update on public.perform_sessions
      as restrictive
      for update to anon, authenticated
      using (true)
      with check (setlist_id is null or public.mixinkey_owns_setlist(setlist_id));
  end if;
end $$;
