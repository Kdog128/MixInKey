-- Phase 7b: optional accounts (Supabase Auth) and the one-time claim of a
-- visitor's client_id data onto an account. Guest mode is unchanged: nothing
-- here touches a visitor who never signs in.
--
-- Model
--   * account_links   one row per account: its canonical visitor id, the
--                     first client_id it claimed. Every device signed in to
--                     the account uses that id from then on.
--   * client_claims   one row per claimed visitor id, ever (primary key on
--                     client_id): which account claimed it, where its rows
--                     live now (canonical_client_id), how (claim | merge) and
--                     the rows moved and kept per table. A visitor id is
--                     claimed at most once.
--
-- Functions (security definer, search_path ''; execute for service_role
-- only — the app's /api/account routes call them with the secret key after
-- verifying the user's Supabase JWT, and pass the verified user id):
--   * client_data_counts(client_id)                rows per table for a visitor id
--   * account_claim_preview(user_id, client_id)    what a claim would do
--   * claim_client_data(user_id, client_id, mode)  the claim
--
-- What claim_client_data guarantees
--   * Atomic: one function call is one transaction.
--   * Serialised: transaction-scoped advisory locks on the account, then on
--     the visitor id (always in that order, so two claims can't deadlock).
--     Two tabs or two devices claiming at the same moment run one after the
--     other, and the second sees the first's result.
--   * Idempotent: the same account claiming the same visitor id again gets
--     'already' with the recorded result; nothing changes.
--   * Exclusive: a visitor id claimed by one account answers 'taken' to every
--     other. The primary key on client_claims and the unique keys on
--     account_links hold even if something bypassed the locks.
--   * First claim moves nothing: the visitor id becomes the account's.
--     A later device either adopts the account's id (no write at all) or
--     merges (mode 'merge'): its rows move to the canonical id by rewriting
--     client_id only, so row ids, links between rows and share links stay
--     valid. The account's favorites and taste profile win over the device's
--     duplicates, which stay behind under the device id (reported as kept),
--     never deleted.
--   * Covers every per-visitor table: the backup's tables (lib/backup/format.ts
--     BACKUP_TABLES; setlist_tracks follow their setlist) plus share_tokens,
--     research_runs and festival_lookups (20261209045000, applied before this
--     file). A later migration that adds a per-visitor table must add
--     it here too (qa/db/assertions.sql checks the list against the schema).
--
-- RLS: on for both tables. An authenticated user reads only their own rows
-- (auth.uid()); anon reads nothing; nobody writes them except the function.
-- Additive only: two new tables, their indexes and policies, three functions.

-- ─── Tables ─────────────────────────────────────────────────────────────────

create table if not exists public.account_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client_id text not null unique
    check (client_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  created_at timestamptz not null default now()
);

comment on table public.account_links is
  'Accounts (Phase 7b): each Supabase Auth user''s canonical visitor id (the first client_id it claimed). Written only by claim_client_data(); RLS on (own row).';

create table if not exists public.client_claims (
  client_id text primary key
    check (client_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  canonical_client_id text not null references public.account_links (client_id) on delete cascade,
  mode text not null check (mode in ('claim', 'merge')),
  -- Rows per table: linked (claim) or moved (merge), and left behind (merge conflicts).
  moved jsonb not null default '{}'::jsonb,
  kept jsonb not null default '{}'::jsonb,
  claimed_at timestamptz not null default now()
);

comment on table public.client_claims is
  'Accounts (Phase 7b): one row per claimed visitor id, ever — who claimed it, where its rows live now, what moved. Written only by claim_client_data(); RLS on (own rows).';

create index if not exists client_claims_user_id_idx on public.client_claims (user_id);
create index if not exists client_claims_canonical_client_id_idx on public.client_claims (canonical_client_id);

alter table public.account_links enable row level security;
alter table public.client_claims enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'account_links' and policyname = 'account_links_own'
  ) then
    create policy account_links_own on public.account_links
      for select to authenticated
      using (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'client_claims' and policyname = 'client_claims_own'
  ) then
    create policy client_claims_own on public.client_claims
      for select to authenticated
      using (user_id = auth.uid());
  end if;
end $$;

-- Data API grants: since Supabase's Oct 30, 2026 switch a new table gets none
-- (20261210040000_data_api_grants.sql). Only the server and the claim
-- functions (security definer) write these; a signed-in account may read its
-- own rows (the policies above), and the anon key nothing. Also tightens a
-- project that had the old defaults.
grant select, insert, update, delete on table public.account_links, public.client_claims to service_role;
grant select on table public.account_links, public.client_claims to authenticated;
revoke all on table public.account_links, public.client_claims from anon;
revoke insert, update, delete, truncate on table public.account_links, public.client_claims from authenticated;

-- ─── client_data_counts(client_id) ──────────────────────────────────────────

create or replace function public.client_data_counts(p_client_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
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
  )
$$;

comment on function public.client_data_counts(text) is
  'Accounts (Phase 7b): rows per per-visitor table for one client_id (setlist_tracks through their setlist). Service role only.';

-- ─── account_claim_preview(user_id, client_id) ──────────────────────────────
--
-- { canonical_client_id: the account's id or null,
--   claim: null (unclaimed) | { mine: true, mode, canonical_client_id, claimed_at } | { mine: false },
--   device: counts for the visitor id while it's unclaimed, else null,
--   account: counts for the canonical id, or null }
-- Another account's claim reveals nothing beyond the fact that it's taken.

create or replace function public.account_claim_preview(p_user_id uuid, p_client_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  canonical text;
  claimed public.client_claims;
begin
  select l.client_id into canonical from public.account_links l where l.user_id = p_user_id;
  select * into claimed from public.client_claims c where c.client_id = p_client_id;
  return jsonb_build_object(
    'canonical_client_id', canonical,
    'claim', case
      when claimed.client_id is null then null
      when claimed.user_id = p_user_id then jsonb_build_object(
        'mine', true, 'mode', claimed.mode, 'canonical_client_id', claimed.canonical_client_id, 'claimed_at', claimed.claimed_at)
      else jsonb_build_object('mine', false)
    end,
    'device', case when claimed.client_id is null then public.client_data_counts(p_client_id) end,
    'account', case when canonical is not null then public.client_data_counts(canonical) end
  );
end
$$;

comment on function public.account_claim_preview(uuid, text) is
  'Accounts (Phase 7b): what claiming a visitor id would do for an account (counts on both sides). Service role only, after the route verified the JWT.';

-- ─── claim_client_data(user_id, client_id, mode) ────────────────────────────
--
-- Answers { status, … }:
--   'claimed'      first claim: the visitor id is now the account's canonical id
--   'merged'       mode 'merge': the visitor id's rows moved to the canonical id
--   'already'      this account claimed this visitor id before (recorded result, no change)
--   'taken'        another account claimed this visitor id (no change)
--   'needs_merge'  mode 'claim' but the account already has a canonical id: merge, or
--                  adopt the canonical id on the device (no write needed) — no change
-- with canonical_client_id, mode, moved, kept and claimed_at where they apply.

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

  insert into public.client_claims (client_id, user_id, canonical_client_id, mode, moved, kept)
  values (p_client_id, p_user_id, canonical, 'merge', moved, kept)
  returning * into claimed;
  return jsonb_build_object(
    'status', 'merged', 'mode', claimed.mode, 'canonical_client_id', claimed.canonical_client_id,
    'moved', claimed.moved, 'kept', claimed.kept, 'claimed_at', claimed.claimed_at);
end
$$;

comment on function public.claim_client_data(uuid, text, text) is
  'Accounts (Phase 7b): the one-time, idempotent, serialised claim of a visitor id''s data for an account (first claim links, merge moves). Service role only.';

revoke all on function public.client_data_counts(text) from public, anon, authenticated;
revoke all on function public.account_claim_preview(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_client_data(uuid, text, text) from public, anon, authenticated;
grant execute on function public.client_data_counts(text) to service_role;
grant execute on function public.account_claim_preview(uuid, text) to service_role;
grant execute on function public.claim_client_data(uuid, text, text) to service_role;
