-- Data API grants (20261210040000_data_api_grants.sql): since Supabase's
-- Oct 30, 2026 switch, a new public table is reachable through the Data API
-- only if a migration grants it (bootstrap.sql models that). Run by
-- qa/db/test-migrations.sh after the other assertions. Checks every public
-- table, so a later migration that forgets its grants fails here.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

select qa.ok(
  'grants: service_role can read and write every public table',
  count(*) = 0,
  'missing on: ' || string_agg(c.relname, ', ' order by c.relname)
)
  from pg_class c
 where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
   and exists (
     select 1 from unnest(array['select', 'insert', 'update', 'delete']) priv
      where not has_table_privilege('service_role', c.oid, priv)
   );

select qa.ok(
  'grants: anon and authenticated can read and write every table with a visitor policy',
  count(*) = 0,
  'missing on: ' || string_agg(distinct p.tablename, ', ')
)
  from pg_policies p
 where p.schemaname = 'public' and p.roles::text[] && array['anon', 'authenticated']
   and exists (
     select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) priv
      where not has_table_privilege(r, format('public.%I', p.tablename), priv)
   );
