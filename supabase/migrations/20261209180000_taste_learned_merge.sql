-- Learned taste signals: change one entry of a map against the stored value.
--
-- update_taste_learned (20261209100000) replaces whole top-level keys of
-- `learned`. Two writers of one key still raced: a Spotify sync and a
-- Last.fm sync at the same moment each wrote `listening` from what they had
-- read, so one silently erased the other.
--
-- patch_taste_learned(client_id, set, merge) takes its place: `set` replaces
-- top-level keys as before (the played-sets feed, `sets`), and `merge` —
-- {key: {entry: value}} — sets those entries of the object at `key` (a JSON
-- null removes the entry), leaving its other entries as stored. All under the
-- profile's row lock; the update moves updated_at (the trigger), so a
-- reaction's compare-and-swap (recs_record_reaction, 20261210020000) works its
-- change out again rather than overwriting this. Artist / style scores and
-- notes are the reactions' (lib/dig/taste.ts relearn); this leaves them alone.
-- Service role only.
--
-- A new name, so re-running 20261209100000 after this can't collide with it;
-- update_taste_learned is dropped (20261209100000's, and the six-argument one
-- an earlier draft of this file, then named learned_merge_and_notes, added,
-- along with change_dig_reactions; see 20261209160000). Safe to re-run.

drop function if exists public.update_taste_learned(text, jsonb, jsonb);
drop function if exists public.update_taste_learned(text, jsonb, jsonb, jsonb, text, integer);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb);

create or replace function public.patch_taste_learned(
  p_client_id text,
  p_set jsonb default '{}'::jsonb,
  p_merge jsonb default '{}'::jsonb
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
    raise exception 'patch_taste_learned: a visitor id (uuid) is required' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_set, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_merge, '{}'::jsonb)) <> 'object' then
    raise exception 'patch_taste_learned: set and merge must be JSON objects' using errcode = '22023';
  end if;

  insert into public.taste_profiles (client_id) values (p_client_id) on conflict (client_id) do nothing;
  select t.learned into merged from public.taste_profiles t where t.client_id = p_client_id for update;

  merged := coalesce(merged, '{}'::jsonb) || coalesce(p_set, '{}'::jsonb);
  -- Entries of an object-valued key, against what's stored.
  for kind in select jsonb_object_keys(coalesce(p_merge, '{}'::jsonb)) loop
    if jsonb_typeof(p_merge -> kind) <> 'object' then
      raise exception 'patch_taste_learned: merge.% must be an object', kind using errcode = '22023';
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

  update public.taste_profiles t set learned = merged where t.client_id = p_client_id;
  return merged;
end
$$;

comment on function public.patch_taste_learned(text, jsonb, jsonb) is
  'Taste profile: replaces the given top-level keys of learned and sets or removes entries of object-valued keys (merge), in one update under the row lock; everything else in learned stays. Service role only.';

revoke all on function public.patch_taste_learned(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.patch_taste_learned(text, jsonb, jsonb) to service_role;
