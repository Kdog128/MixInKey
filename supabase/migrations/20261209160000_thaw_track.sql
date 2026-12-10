-- Graveyard: thawing a track in one transaction.
--
-- Thawing a Dig 🧊 (lib/graveyard/archive-store.ts thawTrack) deletes the
-- track's 🧊 rows and rewrites the artist and style scores they touched in
-- the taste profile, worked out again from the 🔥/🧊 left since the last
-- Reset. Done request by request, a failure after the delete left the old
-- scores in place with no 🧊 to thaw again, and a Reset landing between the
-- read and the write was undone by scores replayed from before it.
--
-- thaw_track(client_id, reaction_ids, reset_at, seen_until, scores) applies a
-- thaw the app planned, all or nothing, under the taste profile's row lock:
--   * it refuses (40001, the app plans again) when the profile's
--     learned.reset_at isn't the one the plan read, when a Dig 🔥/🧊 newer
--     than `seen_until` exists, or when the 🧊 rows aren't all still there;
--   * then deletes those Dig 🧊 rows and sets the scores through
--     update_taste_learned (20261209100000), in the same transaction;
--   * answers how many rows it deleted.
-- Service role only.
--
-- Additive: one new function. Apply after 20261209100000. Safe to re-run.

create or replace function public.thaw_track(
  p_client_id text,
  p_reaction_ids uuid[],
  p_reset_at text,
  p_seen_until timestamptz,
  p_scores jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_reset text;
  n integer;
begin
  if p_client_id is null
     or p_client_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'thaw_track: a visitor id (uuid) is required' using errcode = '22023';
  end if;
  if p_reaction_ids is null or cardinality(p_reaction_ids) = 0 or p_seen_until is null then
    raise exception 'thaw_track: the reactions to thaw and the time they were read are required' using errcode = '22023';
  end if;

  insert into public.taste_profiles (client_id) values (p_client_id) on conflict (client_id) do nothing;
  select t.learned ->> 'reset_at' into current_reset from public.taste_profiles t where t.client_id = p_client_id for update;
  if coalesce(current_reset, '') <> coalesce(p_reset_at, '') then
    raise exception 'thaw_track: the taste profile was reset meanwhile' using errcode = '40001';
  end if;
  if exists (
    select 1 from public.track_reactions r
     where r.client_id = p_client_id and r.context = 'dig' and r.reaction in ('fire', 'ice')
       and r.created_at > p_seen_until and not (r.id = any(p_reaction_ids))
  ) then
    raise exception 'thaw_track: a reaction landed meanwhile' using errcode = '40001';
  end if;

  delete from public.track_reactions r
   where r.client_id = p_client_id and r.context = 'dig' and r.reaction = 'ice' and r.id = any(p_reaction_ids);
  get diagnostics n = row_count;
  if n <> cardinality(p_reaction_ids) then
    raise exception 'thaw_track: the track''s reactions changed meanwhile' using errcode = '40001';
  end if;

  perform public.update_taste_learned(p_client_id, '{}'::jsonb, p_scores);
  return n;
end
$$;

comment on function public.thaw_track(text, uuid[], text, timestamptz, jsonb) is
  'Graveyard: deletes a track''s Dig ice reactions and sets the taste scores they touched, in one transaction, refusing (40001) if a Reset or a new reaction landed since the app read them. Service role only.';

revoke all on function public.thaw_track(text, uuid[], text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.thaw_track(text, uuid[], text, timestamptz, jsonb) to service_role;
