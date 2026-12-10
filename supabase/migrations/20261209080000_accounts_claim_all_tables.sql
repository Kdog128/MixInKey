-- Accounts: the claim covers every per-visitor table, including the phases
-- 10–18 track's (public gigs feed, venues, mashup ideas) and any added later.
--
-- 20261209046000_accounts_claim.sql listed its tables by name, written before
-- 20261209050000_gig_feed.sql and 20261209060000_venues.sql existed, so a
-- merge claim left gig_feeds / gig_publications / venues rows behind on the
-- device's id and the preview didn't count them. This replaces our own two
-- functions (same signatures, grants and security) with versions that:
--   * client_data_counts: count every public table with a client_id column,
--     found at call time (plus setlist_tracks through their setlist);
--   * claim_client_data: as before, plus gig_feeds (one per visitor: the
--     account's wins), venues (a seeded residency the account already has stays
--     behind and moved gigs are repointed to the account's copy), and every
--     other client_id table moved wholesale. Tables that don't exist yet are
--     skipped (to_regclass), so this applies with or without the other track's
--     migrations, in any order after 20261209046000.
--
-- Additive in effect: no table, column or policy changes; only these two
-- functions are replaced. Safe to re-run.

create or replace function public.client_data_counts(p_client_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb := '{}'::jsonb;
  t text;
  n bigint;
begin
  for t in
    select c.table_name::text from information_schema.columns c
      join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'client_id'
       and c.table_name not in ('account_links', 'client_claims')
     order by 1
  loop
    execute format('select count(*) from public.%I where client_id = $1', t) into n using p_client_id;
    result := result || jsonb_build_object(t, n);
  end loop;
  if to_regclass('public.setlist_tracks') is not null and to_regclass('public.setlists') is not null then
    select count(*) into n from public.setlist_tracks st join public.setlists s on s.id = st.setlist_id where s.client_id = p_client_id;
    result := result || jsonb_build_object('setlist_tracks', n);
  end if;
  return result;
end
$$;

comment on function public.client_data_counts(text) is
  'Accounts (Phase 7b, widened by 20261209080000): rows per per-visitor table for one client_id — every public table with a client_id column, plus setlist_tracks through their setlist. Service role only.';

create or replace function public.claim_client_data(p_user_id uuid, p_client_id text, p_mode text default 'claim')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  existing public.client_claims;
  claimed public.client_claims;
  canonical text;
  moved jsonb := '{}'::jsonb;
  kept jsonb := '{}'::jsonb;
  t text;
  n bigint;
begin
  if p_user_id is null or p_client_id is null
     or p_client_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'claim_client_data: a user id and a visitor id (uuid) are required' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('claim', 'merge') then
    raise exception 'claim_client_data: mode must be claim or merge' using errcode = '22023';
  end if;

  -- One claim at a time per account, then per visitor id: always this order.
  perform pg_advisory_xact_lock(hashtextextended('mixinkey:claim:user:' || p_user_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('mixinkey:claim:client:' || p_client_id, 0));

  select * into existing from public.client_claims c where c.client_id = p_client_id;
  if found then
    if existing.user_id <> p_user_id then
      return jsonb_build_object('status', 'taken');
    end if;
    return jsonb_build_object(
      'status', 'already', 'mode', existing.mode, 'canonical_client_id', existing.canonical_client_id,
      'moved', existing.moved, 'kept', existing.kept, 'claimed_at', existing.claimed_at);
  end if;

  select l.client_id into canonical from public.account_links l where l.user_id = p_user_id;

  if canonical is null then
    -- First claim: the visitor id becomes the account's. Its rows stay put.
    insert into public.account_links (user_id, client_id) values (p_user_id, p_client_id);
    insert into public.client_claims (client_id, user_id, canonical_client_id, mode, moved)
    values (p_client_id, p_user_id, p_client_id, 'claim', public.client_data_counts(p_client_id))
    returning * into claimed;
    return jsonb_build_object(
      'status', 'claimed', 'mode', claimed.mode, 'canonical_client_id', claimed.canonical_client_id,
      'moved', claimed.moved, 'kept', claimed.kept, 'claimed_at', claimed.claimed_at);
  end if;

  if p_mode = 'claim' then
    return jsonb_build_object('status', 'needs_merge', 'canonical_client_id', canonical);
  end if;

  -- Merge. Favorites the account already has stay behind (unique per visitor + track).
  select count(*) into n from public.favorites d
   where d.client_id = p_client_id
     and exists (select 1 from public.favorites a where a.client_id = canonical and a.spotify_id = d.spotify_id);
  kept := kept || jsonb_build_object('favorites', n);
  update public.favorites d set client_id = canonical
   where d.client_id = p_client_id
     and not exists (select 1 from public.favorites a where a.client_id = canonical and a.spotify_id = d.spotify_id);
  get diagnostics n = row_count;
  moved := moved || jsonb_build_object('favorites', n);

  -- One taste profile per visitor: the account's wins, the device's stays behind.
  if exists (select 1 from public.taste_profiles where client_id = canonical) then
    select count(*) into n from public.taste_profiles where client_id = p_client_id;
    kept := kept || jsonb_build_object('taste_profiles', n);
    moved := moved || jsonb_build_object('taste_profiles', 0);
  else
    update public.taste_profiles set client_id = canonical where client_id = p_client_id;
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object('taste_profiles', n);
  end if;

  -- Set tracks have no client_id: they follow their setlist.
  select count(*) into n
    from public.setlist_tracks st join public.setlists s on s.id = st.setlist_id
   where s.client_id = p_client_id;
  moved := moved || jsonb_build_object('setlist_tracks', n);

  foreach t in array array[
    'gigs', 'setlists', 'comparison_history', 'gig_pool_tracks', 'gig_bench_tracks', 'track_reactions',
    'perform_sessions', 'perform_events', 'guest_requests', 'share_tokens', 'research_runs', 'festival_lookups'
  ] loop
    execute format('update public.%I set client_id = $1 where client_id = $2', t) using canonical, p_client_id;
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object(t, n);
  end loop;

  -- ── Added by 20261209080000: the phases 10–18 track's tables, and any later one ──
  -- One public feed per visitor (gig_feeds.client_id is its key): the account's wins.
  if to_regclass('public.gig_feeds') is not null then
    if exists (select 1 from public.gig_feeds where client_id = canonical) then
      select count(*) into n from public.gig_feeds where client_id = p_client_id;
      kept := kept || jsonb_build_object('gig_feeds', n);
      moved := moved || jsonb_build_object('gig_feeds', 0);
    else
      update public.gig_feeds set client_id = canonical where client_id = p_client_id;
      get diagnostics n = row_count;
      moved := moved || jsonb_build_object('gig_feeds', n);
    end if;
  end if;

  -- Venues: a seeded residency the account already has (same seed_key) stays
  -- behind, and the moved gigs that pointed at it now point at the account's
  -- copy (gigs moved above, so the same-visitor trigger is satisfied).
  if to_regclass('public.venues') is not null then
    update public.gigs g set venue_id = a.id
      from public.venues d join public.venues a on a.client_id = canonical and a.seed_key = d.seed_key
     where d.client_id = p_client_id and d.seed_key is not null and g.client_id = canonical and g.venue_id = d.id;
    update public.venues d set client_id = canonical
     where d.client_id = p_client_id
       and (d.seed_key is null
            or not exists (select 1 from public.venues a where a.client_id = canonical and a.seed_key = d.seed_key));
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object('venues', n);
    select count(*) into n from public.venues where client_id = p_client_id;
    kept := kept || jsonb_build_object('venues', n);
  end if;

  -- Every other public table with a client_id column (gig_publications,
  -- mashup_ideas, anything added later) moves wholesale. A unique clash
  -- raises and rolls the whole claim back rather than splitting the data.
  for t in
    select c.table_name::text from information_schema.columns c
      join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'client_id'
       and c.table_name not in (
         'account_links', 'client_claims', 'favorites', 'taste_profiles', 'gig_feeds', 'venues',
         'gigs', 'setlists', 'comparison_history', 'gig_pool_tracks', 'gig_bench_tracks', 'track_reactions',
         'perform_sessions', 'perform_events', 'guest_requests', 'share_tokens', 'research_runs', 'festival_lookups')
     order by 1
  loop
    execute format('update public.%I set client_id = $1 where client_id = $2', t) using canonical, p_client_id;
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object(t, n);
  end loop;

  insert into public.client_claims (client_id, user_id, canonical_client_id, mode, moved, kept)
  values (p_client_id, p_user_id, canonical, 'merge', moved, kept)
  returning * into claimed;
  return jsonb_build_object(
    'status', 'merged', 'mode', claimed.mode, 'canonical_client_id', claimed.canonical_client_id,
    'moved', claimed.moved, 'kept', claimed.kept, 'claimed_at', claimed.claimed_at);
end
$$;

comment on function public.claim_client_data(uuid, text, text) is
  'Accounts (Phase 7b, widened by 20261209080000): the one-time, idempotent, serialised claim of a visitor id''s data for an account (first claim links, merge moves every per-visitor table). Service role only.';

revoke all on function public.client_data_counts(text) from public, anon, authenticated;
revoke all on function public.claim_client_data(uuid, text, text) from public, anon, authenticated;
grant execute on function public.client_data_counts(text) to service_role;
grant execute on function public.claim_client_data(uuid, text, text) to service_role;
