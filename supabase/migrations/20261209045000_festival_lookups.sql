-- DJ set cycle, Phase 7 (Integrations): Festival Match's lookup ledger.
--
-- One row per festival page Festival Match researched through Perplexity
-- (brief Phase 7 item 5). It does two jobs:
--   * cost guardrail — the Dig daily caps (lib/dig/caps.ts,
--     DIG_DAILY_CAP_PER_VISITOR / DIG_DAILY_CAP_GLOBAL) count rows with
--     searches > 0 here as well as research runs, so festival lookups and
--     digs share one research budget per visitor and per site;
--   * result cache — a succeeded lookup of the same normalized URL
--     (url_hash = SHA-256 of host-without-www + path + query minus tracking
--     parameters) from the last DIG_CACHE_TTL_HOURS is reused for any
--     visitor without searching again. The cached part is public festival
--     information (name, dates, location, the announced acts), not anyone's
--     data.
-- Pasting a lineup never touches this table.
--
-- Add-only: one new table, its indexes and an RLS policy; nothing existing
-- is altered. Server routes write with the service key (bypassing RLS) and
-- always filter by client_id themselves. RLS is defense in depth for
-- anon-key access: a visitor may read only their own rows (by the
-- x-client-id header, public.mixinkey_client_id() from
-- 20261209020000_cycle_gigs.sql) and can't write at all, so nobody resets
-- their own caps through the anon key.

create table if not exists public.festival_lookups (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  -- The page as asked (fragment dropped) and its cache key's hash.
  url text not null check (char_length(url) <= 500),
  url_hash text not null check (char_length(url_hash) = 64),
  status text not null default 'succeeded' check (status in ('succeeded', 'failed')),
  -- Perplexity calls spent (0 for nothing spent). The caps count rows with searches > 0.
  searches smallint not null default 0 check (searches >= 0),
  -- The lineup as read: { festival: { name, dates, location }, acts: [{ name, day, stage }], notes, sources }.
  festival jsonb not null default '{}'::jsonb,
  -- Why a failed lookup failed (not_found, provider_timeout, rate_limited, bad_response).
  error_code text,
  created_at timestamptz not null default now()
);

comment on table public.festival_lookups is
  'DJ set cycle: festival pages Festival Match researched (counted against the Dig daily caps; succeeded lookups cache the lineup per URL). Per visitor by client_id; RLS on, read-only for visitors.';

create index if not exists festival_lookups_client_id_created_at_idx
  on public.festival_lookups (client_id, created_at desc);
create index if not exists festival_lookups_url_hash_created_at_idx
  on public.festival_lookups (url_hash, created_at desc);
-- The global daily cap counts every visitor's spending lookups since midnight UTC.
create index if not exists festival_lookups_spent_created_at_idx
  on public.festival_lookups (created_at) where searches > 0;

alter table public.festival_lookups enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'festival_lookups' and policyname = 'festival_lookups_visitor_read'
  ) then
    create policy festival_lookups_visitor_read on public.festival_lookups
      for select to anon, authenticated
      using (client_id = public.mixinkey_client_id());
  end if;
end $$;

-- Data API grants: since Supabase's Oct 30, 2026 switch a new table gets none
-- (20261210040000_data_api_grants.sql). The server reads and writes with the
-- secret key; visitors may only read their own lookups (the policy above), so
-- they get select and nothing else, also on a project that had the old defaults.
grant select, insert, update, delete on table public.festival_lookups to service_role;
grant select on table public.festival_lookups to anon, authenticated;
revoke insert, update, delete, truncate on table public.festival_lookups from anon, authenticated;
