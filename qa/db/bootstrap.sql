-- A small Supabase look-alike for testing migrations on a plain local Postgres
-- (qa/db/test-migrations.sh). Not a migration; never run it against Supabase.
--
-- What it reproduces from a Supabase project:
--   * the API roles: anon and authenticated (subject to RLS) and service_role
--     (BYPASSRLS, what the app's secret key acts as);
--   * PostgREST's per-request settings: `request.headers` (JSON of the HTTP
--     headers, e.g. {"x-client-id": "…"}) and `request.jwt.claim.sub`;
--   * an auth.uid() stub reading that claim;
--   * Supabase's default privileges: every table, sequence and function that
--     the migration role creates in `public` is granted to all three API roles,
--     so RLS policies (not grants) are what keep visitors apart;
--   * pgcrypto, as Supabase enables it.
--
-- Run as the cluster superuser `postgres`, which plays Supabase's `postgres`
-- migration role (it owns every table it creates).

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

grant usage on schema public to anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on functions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- PostgREST sets this per request; start every session with no headers.
alter database postgres set request.headers = '{}';

-- Supabase Auth's users table (only the columns the migrations reference).
create table if not exists auth.users (
  id uuid primary key,
  email text
);
