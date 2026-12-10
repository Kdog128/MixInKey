-- Recommendation engine: one 🔥/🧊 change, saved as one transaction, and
-- learned taste that undoes exactly.
-- Add-only: one new function and two new columns on taste_profiles
-- (learned_overflow, learned_reset_at).
--
-- What's Next (lib/recs/personal.ts recordReaction, context 'recs') and Dig
-- (lib/dig/pool.ts reactToTrack, context 'dig', per gig) work out a change from
-- what they read: the track's standing reactions in track_reactions (recs:
-- 🔥/🧊; Dig: 🔥/👍 in the gig) and the visitor's learned taste in
-- taste_profiles. This saves it all or nothing: the old rows out, the new row
-- in and the learned taste. If what it was worked out from is no longer
-- current (a double tap, another tab or server, a reaction elsewhere in
-- between), it saves nothing and returns false, and the app reads again and
-- retries. So each reaction is learned once, and a request that dies half way
-- leaves nothing.
--
-- Learned scores stay within ±5, so a plain −1 undo isn't the inverse of a
-- 🔥 the cap held back. learned_overflow keeps, per artist and style, what the
-- cap is holding back from the uncapped total of the visitor's reactions. Both
-- writers of learned (What's Next here, and Dig's lib/dig/pool.ts) move the
-- total and re-clamp (lib/dig/taste.ts relearn), so taking reactions back in
-- any order lands where the remaining ones put it. learned_reset_at is when
-- the Taste page last cleared learned taste. Each reaction notes the value it
-- was learned under (track.taste_reset_at); one learned under an earlier value
-- was cleared by a reset since, so taking it back takes nothing.
--
-- Only the server calls the function, with the secret key (service_role); anon
-- and authenticated can't execute it. Security invoker: it writes the same rows
-- the server already writes. The new columns inherit taste_profiles' RLS (each
-- visitor's own row). Without this migration the app saves the same change in
-- separate writes, as before, and keeps only the capped scores.

alter table public.taste_profiles
  add column if not exists learned_overflow jsonb not null default '{"artists": {}, "styles": {}}'::jsonb,
  add column if not exists learned_reset_at timestamptz;

comment on column public.taste_profiles.learned_overflow is
  'Per artist and style, what the ±5 cap on learned holds back from the uncapped total of 🔥/🧊 (lib/dig/taste.ts relearn).';
comment on column public.taste_profiles.learned_reset_at is
  'When learned taste was last cleared. A 🔥/🧊 learned under an earlier value (its track.taste_reset_at) no longer counts.';

create or replace function public.recs_record_reaction(
  p_client_id text,
  p_context text,                 -- 'recs' or 'dig'
  p_gig_id uuid,                  -- Dig's gig; null for recs
  p_spotify_id text,
  p_kinds text[],                 -- the reactions that stand (recs: fire, ice; Dig: fire, keep)
  p_standing uuid[],              -- ids of the track's standing reactions the change was worked out from
  p_row jsonb,                    -- the new reaction: {reaction, track_key, title, artist, track}; null takes it back
  p_learned jsonb,                -- the learned taste after it; null leaves the taste alone
  p_overflow jsonb,               -- learned_overflow after it, saved with p_learned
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
       where client_id = p_client_id and context = p_context and spotify_id = p_spotify_id
         and gig_id is not distinct from p_gig_id and reaction = any(p_kinds))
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
         set learned = p_learned, learned_overflow = coalesce(p_overflow, learned_overflow)
       where client_id = p_client_id;
    else
      insert into public.taste_profiles (client_id, learned, learned_overflow)
      values (p_client_id, p_learned, coalesce(p_overflow, '{"artists": {}, "styles": {}}'::jsonb))
      on conflict (client_id) do nothing;
      if not found then
        return false;
      end if;
    end if;
  end if;

  delete from public.track_reactions where client_id = p_client_id and id = any(coalesce(p_standing, '{}'));
  if p_row is not null then
    insert into public.track_reactions (client_id, gig_id, context, reaction, spotify_id, track_key, title, artist, track)
    values (p_client_id, p_gig_id, p_context, p_row->>'reaction', p_spotify_id, p_row->>'track_key', p_row->>'title',
            p_row->>'artist', coalesce(p_row->'track', '{}'::jsonb));
  end if;
  return true;
end;
$$;

revoke all on function public.recs_record_reaction(text, text, uuid, text, text[], uuid[], jsonb, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.recs_record_reaction(text, text, uuid, text, text[], uuid[], jsonb, jsonb, jsonb, timestamptz) to service_role;
