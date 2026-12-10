-- Accounts: the phases 10–18 tables join the client_id claim (Phase 7b's
-- 20261209046000_accounts_claim.sql asks every later per-visitor table to be
-- added there).
--
-- Replaces two of that file's functions with the same bodies plus:
--   * client_data_counts    also counts gig_feeds, gig_publications, venues and
--                           mashup_ideas (now plpgsql, so a table that isn't
--                           there yet is skipped).
--   * claim_client_data     a merge also moves them:
--       - gig_publications and mashup_ideas re-key client_id, like gigs (they
--         follow their gig or set, which move in the same call);
--       - gig_feeds is one per visitor: the account's feed wins, the device's
--         stays behind (reported as kept), like taste_profiles;
--       - venues move, except seeded residencies the account already has
--         (unique client_id + seed_key). Those stay behind, and the moved gigs
--         that pointed at them point at the account's copy instead.
--     The first claim, 'already', 'taken' and 'needs_merge' are unchanged.
--
-- Order-independent: mashup_ideas (Phase 16, 20261209070000) may land on a
-- branch before or after this file; both functions skip a table that doesn't
-- exist yet and cover it once it does.
--
-- Additive in effect: no table or column changes. The functions keep their
-- signatures, security definer, empty search_path and service-role-only
-- execute (re-stated below).

create or replace function public.client_data_counts(p_client_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  counts jsonb;
  tbl text;
  n bigint;
begin
  counts := jsonb_build_object(
    'gigs', (select count(*) from public.gigs where client_id = p_client_id),
    'setlists', (select count(*) from public.setlists where client_id = p_client_id),
    'setlist_tracks', (
      select count(*) from public.setlist_tracks t join public.setlists s on s.id = t.setlist_id where s.client_id = p_client_id
    ),
    'favorites', (select count(*) from public.favorites where client_id = p_client_id),
    'comparison_history', (select count(*) from public.comparison_history where client_id = p_client_id),
    'gig_pool_tracks', (select count(*) from public.gig_pool_tracks where client_id = p_client_id),
    'gig_bench_tracks', (select count(*) from public.gig_bench_tracks where client_id = p_client_id),
    'track_reactions', (select count(*) from public.track_reactions where client_id = p_client_id),
    'taste_profiles', (select count(*) from public.taste_profiles where client_id = p_client_id),
    'perform_sessions', (select count(*) from public.perform_sessions where client_id = p_client_id),
    'perform_events', (select count(*) from public.perform_events where client_id = p_client_id),
    'guest_requests', (select count(*) from public.guest_requests where client_id = p_client_id),
    'share_tokens', (select count(*) from public.share_tokens where client_id = p_client_id),
    'research_runs', (select count(*) from public.research_runs where client_id = p_client_id),
    'festival_lookups', (select count(*) from public.festival_lookups where client_id = p_client_id)
  );
  -- Phases 10–18, each where it exists (this file lands on the 0–9 line before
  -- mashup_ideas does, and on main in either order).
  foreach tbl in array array['gig_feeds', 'gig_publications', 'venues', 'mashup_ideas'] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('select count(*) from public.%I where client_id = $1', tbl) into n using p_client_id;
      counts := counts || jsonb_build_object(tbl, n);
    end if;
  end loop;
  return counts;
end
$$;

comment on function public.client_data_counts(text) is
  'Accounts (Phase 7b, phases 10–18 tables added): rows per per-visitor table for one client_id (setlist_tracks through their setlist). Service role only.';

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
    'perform_sessions', 'perform_events', 'guest_requests', 'share_tokens', 'research_runs', 'festival_lookups',
    'gig_publications', 'mashup_ideas'
  ] loop
    continue when to_regclass('public.' || t) is null;  -- mashup_ideas, before Phase 16 lands
    execute format('update public.%I set client_id = $1 where client_id = $2', t) using canonical, p_client_id;
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object(t, n);
  end loop;

  -- Phases 10–18. One public feed per visitor: the account's wins, the device's stays behind.
  if exists (select 1 from public.gig_feeds where client_id = canonical) then
    select count(*) into n from public.gig_feeds where client_id = p_client_id;
    kept := kept || jsonb_build_object('gig_feeds', n);
    moved := moved || jsonb_build_object('gig_feeds', 0);
  else
    update public.gig_feeds set client_id = canonical where client_id = p_client_id;
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object('gig_feeds', n);
  end if;

  -- Seeded residencies the account already has (same seed_key) stay behind; the
  -- gigs that just moved are pointed at the account's copy first, so a gig never
  -- references another visitor's venue (gigs_venue_same_client checks this).
  update public.gigs g set venue_id = a.id
    from public.venues d join public.venues a on a.client_id = canonical and a.seed_key = d.seed_key
   where d.client_id = p_client_id and g.venue_id = d.id and g.client_id = canonical;
  select count(*) into n from public.venues d
   where d.client_id = p_client_id and d.seed_key is not null
     and exists (select 1 from public.venues a where a.client_id = canonical and a.seed_key = d.seed_key);
  kept := kept || jsonb_build_object('venues', n);
  update public.venues d set client_id = canonical
   where d.client_id = p_client_id
     and not (d.seed_key is not null and exists (select 1 from public.venues a where a.client_id = canonical and a.seed_key = d.seed_key));
  get diagnostics n = row_count;
  moved := moved || jsonb_build_object('venues', n);

  insert into public.client_claims (client_id, user_id, canonical_client_id, mode, moved, kept)
  values (p_client_id, p_user_id, canonical, 'merge', moved, kept)
  returning * into claimed;
  return jsonb_build_object(
    'status', 'merged', 'mode', claimed.mode, 'canonical_client_id', claimed.canonical_client_id,
    'moved', claimed.moved, 'kept', claimed.kept, 'claimed_at', claimed.claimed_at);
end
$$;

comment on function public.claim_client_data(uuid, text, text) is
  'Accounts (Phase 7b, phases 10–18 tables added): the one-time, idempotent, serialised claim of a visitor id''s data for an account (first claim links, merge moves). Service role only.';

revoke all on function public.client_data_counts(text) from public, anon, authenticated;
revoke all on function public.claim_client_data(uuid, text, text) from public, anon, authenticated;
grant execute on function public.client_data_counts(text) to service_role;
grant execute on function public.claim_client_data(uuid, text, text) to service_role;
