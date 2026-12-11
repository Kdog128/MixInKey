-- Accounts: a visitor id can be claimed only by the browser that holds it
-- (code review pr31-3).
--
-- A visitor id (x-client-id) is a bearer id: anyone who learns one can send
-- it. The claim (claim_client_data, 20261209046000 / 080000 / 150000) used to
-- take whatever id the request carried, so any account that learned an id
-- could claim it or merge it into itself, and from then on the real owner got
-- "account_required" everywhere, with no way back.
--
-- Now each browser keeps a random claim key next to its visitor id (never in
-- a URL) and registers its SHA-256 here the first time it runs
-- (POST /api/account/key; the first registration for an id wins and is never
-- replaced). Claiming or merging an id (POST /api/account/claim) and the
-- claim preview need the matching key (x-claim-key). Knowing an id still opens
-- an unclaimed guest's data, as before, but no longer lets anyone make it
-- theirs. An id nobody registered yet (a browser that hasn't been back since
-- this shipped) is registered by the first claim that brings a key.
--
-- The column is visitor_id, not client_id, on purpose: the claim moves every
-- public table with a client_id column into the account, and
-- client_data_counts counts them; a browser's key isn't visitor data.
--
-- Add-only: one table. RLS on with no policies and Data API grants for the
-- server only (service_role), like the other server-only tables. Safe to
-- re-run.

create table if not exists public.visitor_claim_keys (
  visitor_id text primary key
    check (visitor_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

comment on table public.visitor_claim_keys is
  'Accounts: SHA-256 of the claim key each browser registered for its visitor id (first registration wins). Claiming an id needs the key. Server only.';

alter table public.visitor_claim_keys enable row level security;

grant select, insert, update, delete on table public.visitor_claim_keys to service_role;
revoke all on table public.visitor_claim_keys from anon, authenticated;
