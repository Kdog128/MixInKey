-- The shared tracklist no longer gives away what was planned but not played.
--
-- shared_tracklist(token) (20261209040000_review_share.sql), which anyone with
-- a tracklist link can call through the anon key, returned the session's
-- whole plan as Spotify ids, so the tracks a DJ planned and never played
-- could be looked up. The plan is only there to tell a played track that was
-- planned from an off-plan pick (lib/review/share.ts tracklistView); entries
-- for tracks that never started can't match anything. Now it returns only
-- the plan entries whose track started in that session (in plan order,
-- repeats kept), so the page reads exactly as before.
--
-- Replaces one function this track owns: same signature, grants and
-- everything else it returns. Apply after 20261209040000. Safe to re-run.

create or replace function public.shared_tracklist(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with live_token as (
    select t.gig_id, t.client_id
      from public.share_tokens t
     where t.token = p_token
       and t.scope = 'tracklist'
       and t.revoked_at is null
       and (t.expires_at is null or t.expires_at > now())
  ),
  shared_gig as (
    select g.*
      from public.gigs g
      join live_token t on g.id = t.gig_id and g.client_id = t.client_id
  ),
  picked_session as (
    select s.*
      from public.perform_sessions s
      join shared_gig g on s.gig_id = g.id and s.client_id = g.client_id
     where s.mode = 'perform'
     order by (s.status = 'ended') desc, s.started_at desc
     limit 1
  )
  select jsonb_build_object(
    'gig', jsonb_build_object(
      'name', g.name,
      'gig_date', g.gig_date,
      'start_time', g.start_time,
      'end_time', g.end_time,
      'status', g.status,
      'mix_url', g.mix_url
    ),
    'session', (
      select jsonb_build_object(
        'started_at', s.started_at,
        'ended_at', s.ended_at,
        'status', s.status,
        -- Only plan entries for tracks that were played: enough to tell planned from off-plan.
        'plan', coalesce(
          (
            select jsonb_agg(p.item ->> 'spotify_id' order by p.ord)
              from jsonb_array_elements(case when jsonb_typeof(s.plan) = 'array' then s.plan else '[]'::jsonb end)
                   with ordinality p(item, ord)
             where p.item ->> 'spotify_id' in (
               select coalesce(nullif(e.track ->> 'spotify_id', ''), e.spotify_id)
                 from public.perform_events e
                where e.session_id = s.id and e.client_id = s.client_id and e.type = 'track_started'
             )
          ),
          '[]'::jsonb
        )
      )
      from picked_session s
    ),
    'events', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'type', e.type,
            'at', e.at,
            'position', e.position,
            'source', e.source,
            'spotify_id', e.spotify_id,
            'track', case when jsonb_typeof(e.track) = 'object' then jsonb_build_object(
              'spotify_id', e.track ->> 'spotify_id',
              'name', e.track ->> 'name',
              'artist', e.track ->> 'artist',
              'image', e.track ->> 'image',
              'bpm', case when jsonb_typeof(e.track -> 'bpm') = 'number' then e.track -> 'bpm' end,
              'camelot_label', e.track ->> 'camelot_label',
              'duration_ms', case when jsonb_typeof(e.track -> 'duration_ms') = 'number' then e.track -> 'duration_ms' end
            ) end,
            'payload', jsonb_build_object(
              'off_plan', e.payload ->> 'off_plan',
              'request', coalesce(e.payload ->> 'request_id', '') <> ''
            )
          )
          order by e.at, e.created_at
        )
        from public.perform_events e
        join picked_session s on e.session_id = s.id and e.client_id = s.client_id
       where e.type in ('track_started', 'back', 'session_ended')
      ),
      '[]'::jsonb
    )
  )
  from shared_gig g
$$;

comment on function public.shared_tracklist(text) is
  'Read-only tracklist of a gig''s played set for a live tracklist token, else null. Security definer; exposes no client ids, row ids, notes, guests, requests or unplayed plan entries.';

revoke all on function public.shared_tracklist(text) from public;
grant execute on function public.shared_tracklist(text) to anon, authenticated, service_role;
