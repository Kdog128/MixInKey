-- Test scaffolding for qa/db/test-migrations.sh, loaded after the baseline and
-- before the migrations (as `postgres`). Not a migration.
--
-- 1. Snapshots the baseline schema (columns, constraints, RLS flags, triggers,
--    policies) and the sf7x7 stand-in's contents, so assertions.sql can prove
--    the migrations only added things.
-- 2. Defines the `qa` helpers the assertions call: qa.ok records a result;
--    qa.visitor sets the x-client-id request header like PostgREST does;
--    qa.denied / qa.scalar_is / qa.row_count run a statement as the current
--    role and record what happened.

create schema qa;

create table qa.baseline_columns as
select table_name::text, column_name::text, data_type::text, is_nullable::text,
       coalesce(column_default, '')::text as column_default
  from information_schema.columns
 where table_schema = 'public';

create table qa.baseline_constraints as
select conrelid::regclass::text as table_name, conname::text, pg_get_constraintdef(oid) as definition
  from pg_constraint
 where connamespace = 'public'::regnamespace;

create table qa.baseline_tables as
select relname::text, relrowsecurity, relforcerowsecurity
  from pg_class
 where relnamespace = 'public'::regnamespace and relkind = 'r';

create table qa.baseline_triggers as
select tgrelid::regclass::text as table_name, tgname::text
  from pg_trigger
 where not tgisinternal;

create table qa.baseline_policies as
select tablename::text, policyname::text from pg_policies where schemaname = 'public';

create table qa.baseline_guard as
select md5(string_agg(g::text, '|' order by g.id)) as digest from public.sf7x7_guard g;

create table qa.results (
  seq serial primary key,
  name text not null,
  ok boolean not null,
  detail text
);

create function qa.ok(p_name text, p_ok boolean, p_detail text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into qa.results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail)
$$;

-- What PostgREST does per request: the HTTP headers as JSON.
create function qa.headers(p_headers jsonb)
returns void
language sql
as $$
  select set_config('request.headers', p_headers::text, false);
$$;

create function qa.visitor(p_client_id text)
returns void
language sql
as $$
  select set_config('request.headers', jsonb_build_object('x-client-id', p_client_id)::text, false);
$$;

-- `p_sql` must fail with insufficient_privilege (RLS with-check or a missing grant).
create function qa.denied(p_name text, p_sql text)
returns void
language plpgsql
as $$
begin
  execute p_sql;
  perform qa.ok(p_name, false, 'statement succeeded');
exception
  when insufficient_privilege then
    perform qa.ok(p_name, true, sqlerrm);
  when others then
    perform qa.ok(p_name, false, format('unexpected %s: %s', sqlstate, sqlerrm));
end
$$;

-- `p_sql` must succeed.
create function qa.succeeds(p_name text, p_sql text)
returns void
language plpgsql
as $$
begin
  execute p_sql;
  perform qa.ok(p_name, true);
exception
  when others then
    perform qa.ok(p_name, false, format('%s: %s', sqlstate, sqlerrm));
end
$$;

-- `p_sql` returns one value, which must equal `p_expected` (compared as text).
create function qa.scalar_is(p_name text, p_sql text, p_expected text)
returns void
language plpgsql
as $$
declare
  v text;
begin
  execute p_sql into v;
  perform qa.ok(p_name, v is not distinct from p_expected, format('got %s, expected %s', coalesce(v, 'null'), coalesce(p_expected, 'null')));
exception
  when others then
    perform qa.ok(p_name, false, format('%s: %s', sqlstate, sqlerrm));
end
$$;

-- `p_sql` (an UPDATE/DELETE/INSERT) must affect exactly `p_expected` rows.
create function qa.row_count(p_name text, p_sql text, p_expected bigint)
returns void
language plpgsql
as $$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  perform qa.ok(p_name, n = p_expected, format('%s rows, expected %s', n, p_expected));
exception
  when others then
    perform qa.ok(p_name, false, format('%s: %s', sqlstate, sqlerrm));
end
$$;

grant usage on schema qa to anon, authenticated, service_role;
grant execute on all functions in schema qa to anon, authenticated, service_role;
