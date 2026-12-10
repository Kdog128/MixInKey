-- Backup "replace" restore as one transaction, keeping what the backup
-- doesn't carry.
--
-- lib/backup/store.ts used to delete the visitor's rows and then insert the
-- file's, request by request: an insert the database refused (a null in a
-- NOT NULL column, a bad reference) left the visitor with nothing. And
-- deleting their gigs cascaded to rows a backup doesn't include — public feed
-- publications (gig_publications), share links (share_tokens), mashup ideas,
-- each gig's venue — so even restoring a fresh export lost them.
--
-- restore_backup_replace(client_id, tables) does it all in one transaction:
--   * `tables` is a JSON object: backed-up table name → array of rows, as
--     planned by lib/backup/plan.ts. Only the tables named are replaced (a
--     table this database doesn't have yet is simply left out by the caller).
--   * Every row's client_id is forced to the visitor's; set tracks must point
--     at one of the visitor's restored sets.
--   * Before the delete it keeps the visitor's gig_publications, gig- and
--     session-scoped share_tokens, mashup_ideas and gigs.venue_id (each only
--     if that table or column exists), and puts back those whose gig, set or
--     session came back with the same id.
--   * Any error rolls everything back: the visitor's data is as it was.
-- One restore at a time per visitor (advisory lock). Service role only.
--
-- Additive: one new function. Safe to re-run.

create or replace function public.restore_backup_replace(p_client_id text, p_tables jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  order_ text[] := array[
    'gigs', 'setlists', 'setlist_tracks', 'favorites', 'comparison_history', 'gig_pool_tracks',
    'gig_bench_tracks', 'track_reactions', 'taste_profiles', 'perform_sessions', 'perform_events', 'guest_requests'];
  t text;
  i int;
  rows_ jsonb;
  cols text;
  n bigint;
  counts jsonb := '{}'::jsonb;
  kept_publications jsonb := '[]'::jsonb;
  kept_tokens jsonb := '[]'::jsonb;
  kept_mashups jsonb := '[]'::jsonb;
  kept_venues jsonb := '{}'::jsonb;
  has_venue_id boolean;
begin
  if p_client_id is null
     or p_client_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'restore_backup_replace: a visitor id (uuid) is required' using errcode = '22023';
  end if;
  if p_tables is null or jsonb_typeof(p_tables) <> 'object' then
    raise exception 'restore_backup_replace: tables must be a JSON object' using errcode = '22023';
  end if;
  for t in select jsonb_object_keys(p_tables) loop
    if not t = any(order_) then
      raise exception 'restore_backup_replace: % is not a backed-up table', t using errcode = '22023';
    end if;
    if jsonb_typeof(p_tables -> t) <> 'array' then
      raise exception 'restore_backup_replace: % must be an array of rows', t using errcode = '22023';
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('mixinkey:restore:' || p_client_id, 0));

  -- ── Keep what hangs off the visitor's gigs but isn't in a backup ──────────
  if p_tables ? 'gigs' or p_tables ? 'perform_sessions' then
    if to_regclass('public.share_tokens') is not null then
      execute 'select coalesce(jsonb_agg(to_jsonb(s)), ''[]''::jsonb) from public.share_tokens s where s.client_id = $1 and (s.gig_id is not null or s.session_id is not null)'
        into kept_tokens using p_client_id;
    end if;
  end if;
  if p_tables ? 'gigs' then
    if to_regclass('public.gig_publications') is not null then
      execute 'select coalesce(jsonb_agg(to_jsonb(p)), ''[]''::jsonb) from public.gig_publications p where p.client_id = $1'
        into kept_publications using p_client_id;
    end if;
    if to_regclass('public.mashup_ideas') is not null then
      execute 'select coalesce(jsonb_agg(to_jsonb(m)), ''[]''::jsonb) from public.mashup_ideas m where m.client_id = $1'
        into kept_mashups using p_client_id;
    end if;
    select exists (
      select 1 from pg_attribute a
       where a.attrelid = 'public.gigs'::regclass and a.attname = 'venue_id' and not a.attisdropped
    ) into has_venue_id;
    if has_venue_id then
      execute 'select coalesce(jsonb_object_agg(g.id::text, g.venue_id), ''{}''::jsonb) from public.gigs g where g.client_id = $1 and g.venue_id is not null'
        into kept_venues using p_client_id;
    end if;
  end if;

  -- ── Delete, children first ────────────────────────────────────────────────
  for i in reverse array_length(order_, 1) .. 1 loop
    t := order_[i];
    continue when not p_tables ? t;
    if t = 'setlist_tracks' then
      delete from public.setlist_tracks st using public.setlists s where s.id = st.setlist_id and s.client_id = p_client_id;
    else
      execute format('delete from public.%I where client_id = $1', t) using p_client_id;
    end if;
  end loop;

  -- ── Insert the file's rows, parents first ─────────────────────────────────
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
        raise exception 'restore_backup_replace: a set track points at a set that is not this visitor''s' using errcode = '23503';
      end if;
    else
      select jsonb_agg(e || jsonb_build_object('client_id', p_client_id)) into rows_ from jsonb_array_elements(rows_) e;
    end if;
    -- The columns the rows carry (unknown keys are ignored; columns left out take their default when no row has them).
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
      from pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped
       and exists (select 1 from jsonb_array_elements(rows_) e where e ? a.attname);
    execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', t, cols) using rows_;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;

  -- ── Put back what belongs to gigs, sets and sessions that came back ───────
  if jsonb_array_length(kept_tokens) > 0 then
    execute 'insert into public.share_tokens
             select s.* from jsonb_populate_recordset(null::public.share_tokens, $1) s
              where (s.gig_id is null or exists (select 1 from public.gigs g where g.id = s.gig_id and g.client_id = $2))
                and (s.session_id is null or exists (select 1 from public.perform_sessions ps where ps.id = s.session_id and ps.client_id = $2))
             on conflict do nothing'
      using kept_tokens, p_client_id;
  end if;
  if p_tables ? 'gigs' then
    if jsonb_array_length(kept_publications) > 0 then
      execute 'insert into public.gig_publications
               select p.* from jsonb_populate_recordset(null::public.gig_publications, $1) p
                where exists (select 1 from public.gigs g where g.id = p.gig_id and g.client_id = $2)
               on conflict do nothing'
        using kept_publications, p_client_id;
    end if;
    if jsonb_array_length(kept_mashups) > 0 then
      execute 'insert into public.mashup_ideas
               select m.* from jsonb_populate_recordset(null::public.mashup_ideas, $1) m
                where (m.gig_id is null or exists (select 1 from public.gigs g where g.id = m.gig_id and g.client_id = $2))
                  and (m.setlist_id is null or exists (select 1 from public.setlists s where s.id = m.setlist_id and s.client_id = $2))
               on conflict do nothing'
        using kept_mashups, p_client_id;
    end if;
    if kept_venues <> '{}'::jsonb then
      execute 'update public.gigs g set venue_id = (v.value #>> ''{}'')::uuid
                 from jsonb_each($1) v
                where g.client_id = $2 and g.id::text = v.key and g.venue_id is null
                  and exists (select 1 from public.venues ve where ve.id = (v.value #>> ''{}'')::uuid and ve.client_id = $2)'
        using kept_venues, p_client_id;
    end if;
  end if;

  return counts;
end
$$;

comment on function public.restore_backup_replace(text, jsonb) is
  'Backup restore, replace mode: swaps the visitor''s rows in the named backed-up tables for the given rows in one transaction, keeping feed publications, share links, mashup ideas and venue links of gigs that come back. Service role only.';

revoke all on function public.restore_backup_replace(text, jsonb) from public, anon, authenticated;
grant execute on function public.restore_backup_replace(text, jsonb) to service_role;
