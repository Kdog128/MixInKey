-- Backup "merge" restore as one transaction.
--
-- lib/backup/store.ts merged a backup request by request, parents first: a
-- gig, then its pool; a set, then its tracks. When the database refused a
-- row part-way, the parents already written stayed without their children,
-- and a retry couldn't fix it: a merge keeps what the visitor has, so it
-- skips the children of a parent that's already there ("a set you have comes
-- without the file's tracks"). The set stayed empty and the retry said it
-- worked.
--
-- restore_backup_merge(client_id, tables) adds the planned rows in one
-- transaction: everything or nothing, so a retry starts from the same place.
--   * `tables`: backed-up table name → array of rows, as planned by
--     lib/backup/plan.ts in merge mode (rows the visitor already has are
--     already left out). Nothing is deleted.
--   * Every row's client_id is forced to the visitor's; set tracks must point
--     at one of the visitor's sets. The taste profile row is upserted (the
--     app sends the merged profile).
--   * A column a row leaves out takes its default.
--   * One restore at a time per visitor: the same advisory lock as
--     restore_backup_replace, so a merge and a replace never interleave.
-- Service role only.
--
-- Additive: one new function. Safe to re-run.

create or replace function public.restore_backup_merge(p_client_id text, p_tables jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  order_ text[] := array[
    'venues', 'gigs', 'setlists', 'setlist_tracks', 'favorites', 'comparison_history', 'gig_pool_tracks',
    'gig_bench_tracks', 'track_reactions', 'taste_profiles', 'perform_sessions', 'perform_events', 'guest_requests'];
  t text;
  rows_ jsonb;
  cols text;
  excluded_ text;
  keys_ text[];
  n bigint;
  total bigint;
  counts jsonb := '{}'::jsonb;
begin
  if p_client_id is null
     or p_client_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'restore_backup_merge: a visitor id (uuid) is required' using errcode = '22023';
  end if;
  if p_tables is null or jsonb_typeof(p_tables) <> 'object' then
    raise exception 'restore_backup_merge: tables must be a JSON object' using errcode = '22023';
  end if;
  for t in select jsonb_object_keys(p_tables) loop
    if not t = any(order_) then
      raise exception 'restore_backup_merge: % is not a backed-up table', t using errcode = '22023';
    end if;
    if jsonb_typeof(p_tables -> t) <> 'array' then
      raise exception 'restore_backup_merge: % must be an array of rows', t using errcode = '22023';
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('mixinkey:restore:' || p_client_id, 0));

  -- Parents first.
  foreach t in array order_ loop
    continue when not p_tables ? t;
    rows_ := p_tables -> t;
    if jsonb_array_length(rows_) = 0 then
      counts := counts || jsonb_build_object(t, 0);
      continue;
    end if;
    if t = 'setlist_tracks' then
      if exists (
        select 1 from jsonb_array_elements(rows_) e
         where not exists (select 1 from public.setlists s where s.id = (e ->> 'setlist_id')::uuid and s.client_id = p_client_id)
      ) then
        raise exception 'restore_backup_merge: a set track points at a set that is not this visitor''s' using errcode = '23503';
      end if;
    else
      select jsonb_agg(e || jsonb_build_object('client_id', p_client_id)) into rows_ from jsonb_array_elements(rows_) e;
    end if;
    -- Rows grouped by the columns they carry, so a column a row leaves out takes its default (unknown keys are ignored).
    total := 0;
    for keys_ in select distinct array(select jsonb_object_keys(e) order by 1) from jsonb_array_elements(rows_) e loop
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum), string_agg('excluded.' || quote_ident(a.attname), ', ' order by a.attnum)
        into cols, excluded_
        from pg_attribute a
       where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped and a.attname = any(keys_);
      continue when cols is null;
      if t = 'taste_profiles' then
        execute format(
          'insert into public.taste_profiles (%1$s) select %1$s from jsonb_populate_recordset(null::public.taste_profiles, $1)
           on conflict (client_id) do update set (%1$s) = row(%2$s)', cols, excluded_)
          using (select jsonb_agg(e) from jsonb_array_elements(rows_) e where array(select jsonb_object_keys(e) order by 1) = keys_);
      else
        execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', t, cols)
          using (select jsonb_agg(e) from jsonb_array_elements(rows_) e where array(select jsonb_object_keys(e) order by 1) = keys_);
      end if;
      get diagnostics n = row_count;
      total := total + n;
    end loop;
    counts := counts || jsonb_build_object(t, total);
  end loop;

  return counts;
end
$$;

comment on function public.restore_backup_merge(text, jsonb) is
  'Backup restore, merge mode: adds the given rows of the named backed-up tables (and upserts the taste profile) under the visitor''s id, all in one transaction. Service role only.';

revoke all on function public.restore_backup_merge(text, jsonb) from public, anon, authenticated;
grant execute on function public.restore_backup_merge(text, jsonb) to service_role;
