-- Learned taste signals: change one entry of a map, and add a note, against
-- the stored value.
--
-- update_taste_learned (20261209100000) replaced whole top-level keys of
-- `learned`. Two writers of one key still raced: a Spotify sync and a
-- Last.fm sync at the same moment each wrote `listening` from what they had
-- read, so one silently erased the other. And change_dig_reactions
-- (20261209160000) wrote the "what MixInKey learned" notes the app had read
-- before the change, dropping a note another reaction added meanwhile.
--
-- This replaces both functions (the old signatures are dropped):
--   * update_taste_learned(client_id, set, scores, merge, note, max_notes):
--     as before, plus `merge` — {key: {entry: value}} sets those entries of
--     the object at `key` (a JSON null removes the entry), leaving its other
--     entries as stored — and `note`, put first in `notes`, which keeps at
--     most `max_notes`. All under the profile's row lock.
--   * change_dig_reactions(client_id, remove_ids, add, reset_at, snapshot,
--     scores, note, max_notes, scope): as in 20261209160000, with `note`
--     prepended inside the transaction instead of a notes list from the app,
--     and `scope` — {spotify_id, reactions, gig_id?}: the rows the change
--     replaces (a track's standing 🔥/👍 in a gig, or all its 🧊s). Every
--     visitor's Dig reaction matching it must be in `remove_ids`, else the
--     change is refused (40001) and planned again: two 🔥 on one track at once
--     can't both stand.
-- Service role only.
--
-- Additive in effect: two functions replaced. Apply after 20261209160000.
-- Safe to re-run. (A first draft of this file had change_dig_reactions
-- without `scope`; it's dropped too, in case it was applied.)

drop function if exists public.update_taste_learned(text, jsonb, jsonb);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer);

create or replace function public.update_taste_learned(
  p_client_id text,
  p_set jsonb default '{}'::jsonb,
  p_scores jsonb default '{}'::jsonb,
  p_merge jsonb default '{}'::jsonb,
  p_note text default null,
  p_max_notes integer default 30
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  merged jsonb;
  kind text;
  entry record;
  map jsonb;
begin
  if p_client_id is null
     or p_client_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'update_taste_learned: a visitor id (uuid) is required' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_set, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_scores, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_merge, '{}'::jsonb)) <> 'object' then
    raise exception 'update_taste_learned: set, scores and merge must be JSON objects' using errcode = '22023';
  end if;

  insert into public.taste_profiles (client_id) values (p_client_id) on conflict (client_id) do nothing;
  select t.learned into merged from public.taste_profiles t where t.client_id = p_client_id for update;

  merged := coalesce(merged, '{}'::jsonb) || coalesce(p_set, '{}'::jsonb);
  for kind in select jsonb_object_keys(coalesce(p_scores, '{}'::jsonb)) loop
    if kind not in ('artists', 'styles') then
      raise exception 'update_taste_learned: scores are for artists or styles, not %', kind using errcode = '22023';
    end if;
    if jsonb_typeof(p_scores -> kind) <> 'object' then
      raise exception 'update_taste_learned: scores.% must be an object', kind using errcode = '22023';
    end if;
    map := case when jsonb_typeof(merged -> kind) = 'object' then merged -> kind else '{}'::jsonb end;
    for entry in select e.key, e.value from jsonb_each(p_scores -> kind) e loop
      if jsonb_typeof(entry.value) <> 'number' then
        raise exception 'update_taste_learned: scores.%.% must be a number', kind, entry.key using errcode = '22023';
      end if;
      if (entry.value #>> '{}')::numeric = 0 then
        map := map - entry.key;
      else
        map := map || jsonb_build_object(entry.key, entry.value);
      end if;
    end loop;
    merged := jsonb_set(merged, array[kind], map, true);
  end loop;

  -- Entries of an object-valued key, against what's stored.
  for kind in select jsonb_object_keys(coalesce(p_merge, '{}'::jsonb)) loop
    if jsonb_typeof(p_merge -> kind) <> 'object' then
      raise exception 'update_taste_learned: merge.% must be an object', kind using errcode = '22023';
    end if;
    map := case when jsonb_typeof(merged -> kind) = 'object' then merged -> kind else '{}'::jsonb end;
    for entry in select e.key, e.value from jsonb_each(p_merge -> kind) e loop
      if jsonb_typeof(entry.value) = 'null' then
        map := map - entry.key;
      else
        map := map || jsonb_build_object(entry.key, entry.value);
      end if;
    end loop;
    merged := jsonb_set(merged, array[kind], map, true);
  end loop;

  -- The newest note first, at most max_notes kept.
  if p_note is not null then
    merged := jsonb_set(merged, array['notes'], (
      select coalesce(jsonb_agg(n.value order by n.ord), '[]'::jsonb)
        from jsonb_array_elements(
               jsonb_build_array(p_note) || case when jsonb_typeof(merged -> 'notes') = 'array' then merged -> 'notes' else '[]'::jsonb end
             ) with ordinality n(value, ord)
       where n.ord <= greatest(coalesce(p_max_notes, 30), 1)
    ), true);
  end if;

  update public.taste_profiles t set learned = merged where t.client_id = p_client_id;
  return merged;
end
$$;

comment on function public.update_taste_learned(text, jsonb, jsonb, jsonb, text, integer) is
  'Taste profile: replaces the given top-level keys of learned, sets (0: removes) artist / style scores, sets or removes entries of object-valued keys (merge), and puts a note first, in one update under the row lock; everything else in learned stays. Service role only.';

revoke all on function public.update_taste_learned(text, jsonb, jsonb, jsonb, text, integer) from public, anon, authenticated;
grant execute on function public.update_taste_learned(text, jsonb, jsonb, jsonb, text, integer) to service_role;

create or replace function public.change_dig_reactions(
  p_client_id text,
  p_remove_ids uuid[],
  p_add jsonb,
  p_reset_at text,
  p_snapshot uuid[],
  p_scores jsonb,
  p_note text default null,
  p_max_notes integer default 30,
  p_scope jsonb default null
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
  if p_scope is not null and (jsonb_typeof(p_scope) <> 'object' or jsonb_typeof(p_scope -> 'spotify_id') <> 'string'
                              or jsonb_typeof(p_scope -> 'reactions') <> 'array') then
    raise exception 'change_dig_reactions: scope needs a spotify_id and reactions' using errcode = '22023';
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
  -- The rows this change replaces must all be in remove_ids (another change may have added one since the app looked).
  if p_scope is not null and exists (
    select 1 from public.track_reactions r
     where r.client_id = p_client_id and r.context = 'dig' and r.spotify_id = p_scope ->> 'spotify_id'
       and r.reaction in (select jsonb_array_elements_text(p_scope -> 'reactions'))
       and (jsonb_typeof(p_scope -> 'gig_id') is distinct from 'string' or r.gig_id = (p_scope ->> 'gig_id')::uuid)
       and not (r.id = any(p_remove_ids))
  ) then
    raise exception 'change_dig_reactions: the track''s reactions changed meanwhile' using errcode = '40001';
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

  perform public.update_taste_learned(p_client_id, '{}'::jsonb, coalesce(p_scores, '{}'::jsonb), '{}'::jsonb, p_note, p_max_notes);
  return jsonb_build_object('removed', n, 'added_id', added);
end
$$;

comment on function public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb) is
  'Dig: removes and adds a visitor''s Dig reactions, sets the learned scores they touch and puts the new note first, in one transaction under the taste profile''s lock, refusing (40001) a plan that a Reset or another change made stale, or that misses a row it replaces (scope). Service role only.';

revoke all on function public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb) to service_role;
