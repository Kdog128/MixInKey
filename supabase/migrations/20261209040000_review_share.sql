-- Phase 6 (Review): the read-only tracklist share page.
--
-- Adds:
--   * public.shared_tracklist(token)   the read path behind /t/<token>: for a
--                                      live `tracklist` token, the gig's public
--                                      fields and the set as it was played
--                                      (security definer, stable, JSON)
-- Add-only: creates one new function; touches no table, column or policy.
--
-- Access model: as in part 4 (20261209020300_cycle_share.sql). Tokens are
-- minted, rotated and revoked by the owner through the server routes
-- (service key, filtered by client_id). A token never opens table access:
-- anon still can't read perform_sessions / perform_events (their policies
-- need the owner's x-client-id), and this function is the only way to read a
-- played set through one. Pool tokens keep using shared_gig(); a tracklist
-- token also opens shared_gig() (the pool), as part 4 already allows.
--
-- What it returns (null for an unknown, revoked, expired or other-scope
-- token):
--   { "gig": { name, gig_date, start_time, end_time, status, mix_url },
--     "session": null | { started_at, ended_at, status,
--                         "plan": [ spotify_id, … ] },
--     "events": [ { type, at, position, source, spotify_id,
--                   track: { spotify_id, name, artist, image, bpm,
--                            camelot_label, duration_ms },
--                   payload: { off_plan, request } } ] }
-- The session is the gig's latest *ended* Perform-mode session, else its
-- latest one (lib/review/store.ts pickSession); Chill sessions are never
-- shared. Only the events the played order needs are returned
-- (track_started, back, session_ended), with the track snapshot rebuilt key
-- by key and the payload cut to where an off-plan pick came from and whether
-- it answered a guest request (true/false: no request id, guest name or
-- request text). The plan is spotify ids only, for matching played tracks to
-- it (what was planned but never played stays private). No client ids, row
-- ids, brief, venue/vibe notes, prep, review rating/notes, requests, crowd
-- taps or controller events. Phase 14's public gigs feed links to /t/<token>.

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
        'plan', coalesce(
          (
            select jsonb_agg(p.item ->> 'spotify_id' order by p.ord)
              from jsonb_array_elements(case when jsonb_typeof(s.plan) = 'array' then s.plan else '[]'::jsonb end)
                   with ordinality p(item, ord)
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
  'Read-only tracklist of a gig''s played set for a live tracklist token, else null. Security definer; exposes no client ids, row ids, notes, guests or requests.';

revoke all on function public.shared_tracklist(text) from public;
grant execute on function public.shared_tracklist(text) to anon, authenticated, service_role;
