-- A claimed visitor id answers only to its account, in the database too.
--
-- Every per-visitor table's RLS checks `client_id = public.mixinkey_client_id()`,
-- the x-client-id request header. Since Phase 8a the app's routes (service
-- key) accept a claimed visitor id only with its account's session
-- (lib/account/visitor.ts). But the anon key is public (the browser's Realtime
-- client uses it), so whoever still held a claimed id (the guest browser
-- after its owner signed in elsewhere, a copied ?client_id link) could read
-- and change the account's rows straight through PostgREST with that header.
--
-- mixinkey_client_id() now answers null for a visitor id in client_claims
-- unless the request is signed in (Supabase Auth JWT) as the account that
-- claimed it. Every policy built on it follows: this track's tables and the
-- other tracks' (gig feeds, venues, mashup ideas). Guest ids that were never
-- claimed work as before.
--
-- Replaces one function this track owns (20261209020000_cycle_gigs.sql):
-- same signature, now security definer to read client_claims (RLS keeps anon
-- out of it). Apply after 20261209046000_accounts_claim.sql. Safe to re-run.

create or replace function public.mixinkey_client_id()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select h.id
    from (
      select nullif(trim(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-client-id', '')), '') as id
    ) h
   where not exists (
     select 1 from public.client_claims c where c.client_id = h.id and c.user_id is distinct from auth.uid()
   )
$$;

comment on function public.mixinkey_client_id() is
  'The visitor id from the x-client-id request header (PostgREST request.headers), or null; null too for a claimed id unless the request is signed in as the account that claimed it. Used by the per-visitor tables'' RLS policies.';
