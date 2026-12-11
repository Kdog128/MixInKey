-- Accounts: a merge turns the device's backup link off instead of moving it.
--
-- The backup link (share_tokens scope 'backup', 20261209020300) is
-- visitor-wide: it exports everything its visitor id has. A merge claim
-- (20261209080000) moved all of the device's share tokens onto the account,
-- so a backup link made for one device (maybe handed to a scheduled job)
-- started exporting the whole merged account.
--
-- claim_client_data is replaced (same signature, grants and security) with
-- the 20261209080000 version plus one change: on a merge the device's
-- backup-scope tokens are revoked and stay behind (reported under `kept`);
-- its gig and session links (pool, tracklist, crowd, requests) still move
-- with their gigs. The account's own backup link is untouched; the DJ makes
-- a new one in Settings if they want one for the merged data.
--
-- A second change (2026-12-11): when the account's taste profile wins, the
-- device's 🔥/🧊 rows move with `track.taste_reset_at` set to the epoch, a
-- reset generation no profile has. They taught the device's profile, which
-- stays behind; without this, taking one back under the account's profile
-- (un-🔥, a graveyard thaw: recs_record_reaction, lib/dig/taste.ts
-- forgotten) would change the account's scores by a reaction it never
-- learned. If you applied this file before then, apply it again.
--
-- Additive in effect: one function replaced. Safe to re-run.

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
    -- The device's 🔥/🧊 taught the profile that stays behind, not the account's. Noted as learned under a
    -- reset generation no profile has (the epoch; lib/dig/taste.ts UNLEARNED), they move with the rest but
    -- taking one back (un-🔥, a thaw) leaves the account's scores alone.
    update public.track_reactions r
       set track = case when jsonb_typeof(r.track) = 'object' then r.track else '{}'::jsonb end
                   || jsonb_build_object('taste_reset_at', '1970-01-01T00:00:00.000Z')
     where r.client_id = p_client_id and r.reaction in ('fire', 'ice');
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

  -- The device's backup link (scope 'backup', visitor-wide) is turned off and stays behind: moved, it would
  -- start exporting the whole merged account to whoever holds a link made for one device.
  update public.share_tokens set revoked_at = coalesce(revoked_at, now()) where client_id = p_client_id and scope = 'backup';
  select count(*) into n from public.share_tokens where client_id = p_client_id and scope = 'backup';
  kept := kept || jsonb_build_object('share_tokens', n);
  update public.share_tokens set client_id = canonical where client_id = p_client_id and scope <> 'backup';
  get diagnostics n = row_count;
  moved := moved || jsonb_build_object('share_tokens', n);

  foreach t in array array[
    'gigs', 'setlists', 'comparison_history', 'gig_pool_tracks', 'gig_bench_tracks', 'track_reactions',
    'perform_sessions', 'perform_events', 'guest_requests', 'research_runs', 'festival_lookups'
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
  'Accounts (Phase 7b, widened by 20261209080000; 20261209150000: a merge turns the device''s backup link off): the one-time, idempotent, serialised claim of a visitor id''s data for an account (first claim links, merge moves every per-visitor table). Service role only.';


revoke all on function public.claim_client_data(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_client_data(uuid, text, text) to service_role;
