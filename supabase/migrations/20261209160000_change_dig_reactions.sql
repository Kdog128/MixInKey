-- Dig reactions and the learned scores they add up to, changed together.
--
-- The learned artist and style scores (taste_profiles.learned) are what the
-- visitor's Dig 🔥/🧊 since the last Reset add up to. Two things change both
-- the reactions and the scores: reacting to a pool track
-- (lib/dig/pool.ts reactToTrack) and thawing a track's 🧊s in the graveyard
-- (lib/graveyard/archive-store.ts thawTrack). Done request by request, they
-- could leave the two out of step: a failure between the writes, a Reset
-- landing between the read and the write, or one change's scores written over
-- another's (a reaction saved its scores before its row, so a thaw in between
-- replayed without it and overwrote the penalty).
--
-- change_dig_reactions(client_id, remove_ids, add, reset_at, snapshot, scores, set)
-- applies a change the app planned (lib/dig/reaction-change.ts), all or
-- nothing, under the taste profile's row lock:
--   * it refuses (40001, the app plans again) when the profile's
--     learned.reset_at isn't the one the plan read, or when the Dig 🔥/🧊
--     since that Reset aren't exactly `snapshot` (the reactions the scores were
--     replayed from: one added or removed by another change makes them stale);
--   * deletes the visitor's Dig reactions `remove_ids` (all must be there),
--     adds `add` (a Dig reaction row; client_id and context are forced, its gig
--     must be the visitor's; columns it leaves out take their defaults);
--   * sets `scores` and replaces the top-level keys in `set` (the newest
--     notes) through update_taste_learned (20261209100000);
--   * answers { removed, added_id }.
-- Every change runs under the same lock and check, so concurrent reactions,
-- thaws and Resets never overwrite each other. Service role only.
--
-- Additive: one new function. Apply after 20261209100000. Safe to re-run.
-- Earlier drafts of this file added thaw_track(); it's dropped here in case
-- one was applied.

drop function if exists public.thaw_track(text, uuid[], text, timestamptz, jsonb);
drop function if exists public.thaw_track(text, uuid[], text, uuid[], jsonb);

create or replace function public.change_dig_reactions(
  p_client_id text,
  p_remove_ids uuid[],
  p_add jsonb,
  p_reset_at text,
  p_snapshot uuid[],
  p_scores jsonb,
  p_set jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_reset text;
  n integer;
  row_ jsonb;
  cols text;
  added uuid;
begin
  if p_client_id is null
     or p_client_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'change_dig_reactions: a visitor id (uuid) is required' using errcode = '22023';
  end if;
  if p_remove_ids is null or p_snapshot is null or (cardinality(p_remove_ids) = 0 and p_add is null) then
    raise exception 'change_dig_reactions: a change and the reactions its scores were replayed from are required' using errcode = '22023';
  end if;
  if p_add is not null and (jsonb_typeof(p_add) <> 'object' or coalesce(p_add ->> 'context', 'dig') <> 'dig') then
    raise exception 'change_dig_reactions: the reaction to add must be a Dig reaction' using errcode = '22023';
  end if;
  if p_add ? 'gig_id' and jsonb_typeof(p_add -> 'gig_id') = 'string'
     and not exists (select 1 from public.gigs g where g.id = (p_add ->> 'gig_id')::uuid and g.client_id = p_client_id) then
    raise exception 'change_dig_reactions: the gig is not this visitor''s' using errcode = '23503';
  end if;

  insert into public.taste_profiles (client_id) values (p_client_id) on conflict (client_id) do nothing;
  select t.learned ->> 'reset_at' into current_reset from public.taste_profiles t where t.client_id = p_client_id for update;
  if coalesce(current_reset, '') <> coalesce(p_reset_at, '') then
    raise exception 'change_dig_reactions: the taste profile was reset meanwhile' using errcode = '40001';
  end if;
  -- The reactions the scores are replayed from must be exactly the snapshot: none added, none removed.
  select count(*) into n
    from public.track_reactions r
   where r.client_id = p_client_id and r.context = 'dig' and r.reaction in ('fire', 'ice')
     and (p_reset_at is null or r.created_at > p_reset_at::timestamptz)
     and r.id = any(p_snapshot);
  if n <> (select count(distinct x) from unnest(p_snapshot) x) or exists (
    select 1 from public.track_reactions r
     where r.client_id = p_client_id and r.context = 'dig' and r.reaction in ('fire', 'ice')
       and (p_reset_at is null or r.created_at > p_reset_at::timestamptz)
       and not (r.id = any(p_snapshot))
  ) then
    raise exception 'change_dig_reactions: the reactions changed meanwhile' using errcode = '40001';
  end if;

  delete from public.track_reactions r
   where r.client_id = p_client_id and r.context = 'dig' and r.id = any(p_remove_ids);
  get diagnostics n = row_count;
  if n <> (select count(distinct x) from unnest(p_remove_ids) x) then
    raise exception 'change_dig_reactions: the reactions to remove changed meanwhile' using errcode = '40001';
  end if;

  if p_add is not null then
    row_ := (p_add - 'id' - 'created_at') || jsonb_build_object('client_id', p_client_id, 'context', 'dig');
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
      from pg_attribute a
     where a.attrelid = 'public.track_reactions'::regclass and a.attnum > 0 and not a.attisdropped and row_ ? a.attname;
    execute format('insert into public.track_reactions (%1$s) select %1$s from jsonb_populate_record(null::public.track_reactions, $1) returning id', cols)
      into added using row_;
  end if;

  perform public.update_taste_learned(p_client_id, coalesce(p_set, '{}'::jsonb), coalesce(p_scores, '{}'::jsonb));
  return jsonb_build_object('removed', n, 'added_id', added);
end
$$;

comment on function public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb) is
  'Dig: removes and adds a visitor''s Dig reactions and sets the learned scores they touch, in one transaction under the taste profile''s lock, refusing (40001) a plan that a Reset or another change made stale. Service role only.';

revoke all on function public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb) to service_role;
