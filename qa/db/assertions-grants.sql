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

-- Each permissive visitor policy needs the privileges its command covers for the roles it names (`for all`:
-- all four; a read-only policy such as festival_lookups' or the account tables': select), so visitors get
-- what RLS lets them do and nothing it would only refuse later.
select qa.ok(
  'grants: anon and authenticated have what each of their visitor policies allows, except research_runs writes',
  count(*) = 0,
  'missing on: ' || string_agg(distinct p.tablename || ' (' || r || ' ' || priv || ')', ', ')
)
  from pg_policies p
 cross join unnest(array['anon', 'authenticated']) r
 cross join unnest(case p.cmd when 'ALL' then array['select', 'insert', 'update', 'delete'] else array[lower(p.cmd)] end) priv
 where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and r = any(p.roles::text[])
   and not has_table_privilege(r, format('public.%I', p.tablename), priv)
   and not (p.tablename = 'research_runs' and priv <> 'select');

-- The Dig spend caps count research_runs, and the worker runs queued ones: only the server writes them.
select qa.ok(
  'grants: visitors can read research_runs but not write them',
  bool_and(has_table_privilege(r, 'public.research_runs', 'select'))
  and not bool_or(has_table_privilege(r, 'public.research_runs', 'insert')
                  or has_table_privilege(r, 'public.research_runs', 'update')
                  or has_table_privilege(r, 'public.research_runs', 'delete'))
)
  from unnest(array['anon', 'authenticated']) r;
