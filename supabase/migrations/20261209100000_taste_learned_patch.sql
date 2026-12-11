-- Learned taste signals: change only the parts you mean to, atomically.
--
-- Writers of taste_profiles.learned used to read the whole JSON, change it in
-- the app and write it all back. Two writers at once lost one write: a
-- post-set review saving its patterns (learned.sets) could put back signals
-- a Reset had just cleared, and thawing a track could do the same.
--
-- update_taste_learned(client_id, set, scores) changes the stored value in one
-- UPDATE, under the row lock, and answers the result:
--   * `set`: top-level keys of `learned` to replace (e.g. {"sets": …});
--   * `scores`: {"artists": {name: score}, "styles": {name: score}} — those
--     entries only; a score of 0 removes the entry.
-- Everything else in `learned` stays as the database has it. The row is
-- created with its defaults first when the visitor has none.
-- Service role only (the app's routes call it with the service key and
-- their own client_id check), like the other functions here.
--
-- Additive: one new function. Safe to re-run.

create or replace function public.update_taste_learned(p_client_id text, p_set jsonb default '{}'::jsonb, p_scores jsonb default '{}'::jsonb)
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
  if jsonb_typeof(coalesce(p_set, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_scores, '{}'::jsonb)) <> 'object' then
    raise exception 'update_taste_learned: set and scores must be JSON objects' using errcode = '22023';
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

  update public.taste_profiles t set learned = merged where t.client_id = p_client_id;
  return merged;
end
$$;

comment on function public.update_taste_learned(text, jsonb, jsonb) is
  'Taste profile: replaces the given top-level keys of learned and sets (0: removes) the given artist / style scores, in one update under the row lock; everything else in learned stays. Service role only.';

revoke all on function public.update_taste_learned(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.update_taste_learned(text, jsonb, jsonb) to service_role;
