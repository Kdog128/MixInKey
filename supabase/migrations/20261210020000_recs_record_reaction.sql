-- Recommendation engine: one 🔥/🧊 change, saved as one transaction.
-- Add-only: one new function and one new column (taste_profiles.recs_overflow).
--
-- lib/recs/personal.ts (recordReaction) works out a change from what it read:
-- the track's standing recs reactions in track_reactions and the visitor's
-- learned taste in taste_profiles. This saves it all or nothing: the old rows
-- out, the new row in (with what it taught, in track.applied, so an undo is
-- exact) and the learned taste. If what it was worked out from is no longer
-- current (a double tap, another tab, a Dig reaction in between), it saves
-- nothing and returns false, and the app reads again and retries. So each
-- reaction is learned once, and a request that dies half way leaves nothing.
--
-- Learned scores stay within ±5, so a plain −1 undo isn't the inverse of a
-- 🔥 the cap held back. recs_overflow keeps, per artist and style, what the
-- cap is holding back from the uncapped total of the visitor's reactions;
-- the app moves the total and re-clamps, so taking reactions back in any
-- order lands where the remaining ones put it. Dig doesn't read or write it.
--
-- Only the server calls it, with the secret key (service_role); anon and
-- authenticated can't execute it. Security invoker: it writes the same rows the
-- server already writes. The new column inherits taste_profiles' RLS (each
-- visitor's own row). Without this migration the app saves the same change in
-- separate writes, as before, and doesn't keep the overflow.

alter table public.taste_profiles
  add column if not exists recs_overflow jsonb not null default '{"artists": {}, "styles": {}}'::jsonb;

comment on column public.taste_profiles.recs_overflow is
  'Recommendation engine: per artist and style, what the ±5 cap on learned holds back from the uncapped total of 🔥/🧊 (lib/recs/personal.ts).';

create or replace function public.recs_record_reaction(
  p_client_id text,
  p_spotify_id text,
  p_standing uuid[],              -- ids of the track's standing recs reactions the change was worked out from
  p_row jsonb,                    -- the new reaction: {reaction, track_key, title, artist, track}; null takes it back
  p_learned jsonb,                -- the learned taste after it; null leaves the taste alone
  p_overflow jsonb,               -- recs_overflow after it, saved with p_learned
  p_taste_updated_at timestamptz  -- taste_profiles.updated_at it was worked out from; null if there was no profile
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_found boolean;
  v_updated_at timestamptz;
begin
  -- One change per visitor at a time, so the checks below can't race (a profile may not exist yet).
  perform pg_advisory_xact_lock(hashtextextended('recs_record_reaction:' || p_client_id, 0));

  if (select coalesce(array_agg(id order by id), '{}')
        from public.track_reactions
       where client_id = p_client_id and context = 'recs' and spotify_id = p_spotify_id
         and reaction in ('fire', 'ice'))
     is distinct from
     (select coalesce(array_agg(s order by s), '{}') from unnest(coalesce(p_standing, '{}')) s) then
    return false;
  end if;

  if p_learned is not null then
    -- Locked until commit, so a Dig write can't land between this check and the update.
    select updated_at into v_updated_at from public.taste_profiles where client_id = p_client_id for update;
    v_found := found;
    if v_found is distinct from (p_taste_updated_at is not null) or v_updated_at is distinct from p_taste_updated_at then
      return false;
    end if;
    -- The taste first, so a refusal comes before any reaction changes. With no profile there's no row to lock:
    -- if a quiz answer, export setting or Dig 🔥 creates it meanwhile, this inserts nothing and the app retries.
    if v_found then
      update public.taste_profiles
         set learned = p_learned, recs_overflow = coalesce(p_overflow, recs_overflow)
       where client_id = p_client_id;
    else
      insert into public.taste_profiles (client_id, learned, recs_overflow)
      values (p_client_id, p_learned, coalesce(p_overflow, '{"artists": {}, "styles": {}}'::jsonb))
      on conflict (client_id) do nothing;
      if not found then
        return false;
      end if;
    end if;
  end if;

  delete from public.track_reactions where client_id = p_client_id and id = any(coalesce(p_standing, '{}'));
  if p_row is not null then
    insert into public.track_reactions (client_id, context, reaction, spotify_id, track_key, title, artist, track)
    values (p_client_id, 'recs', p_row->>'reaction', p_spotify_id, p_row->>'track_key', p_row->>'title',
            p_row->>'artist', coalesce(p_row->'track', '{}'::jsonb));
  end if;
  return true;
end;
$$;

revoke all on function public.recs_record_reaction(text, text, uuid[], jsonb, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.recs_record_reaction(text, text, uuid[], jsonb, jsonb, jsonb, timestamptz) to service_role;
