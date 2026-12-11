-- Assertions for re-running migrations. test-migrations.sh applies every
-- supabase/migrations file twice before the assertion files run, so these
-- check the state after the second pass. Production is migrated by hand
-- (docs/MIGRATIONS.md), so files must be safe to run again, and a re-run
-- must not undo hardening that was applied to production directly.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

-- Production pins search_path = '' on these (applied directly, Dec 2026). The
-- files must too: `create or replace function` without it would reset it.
select qa.ok(
  format('rerun: %s keeps search_path = ''''', f.name),
  coalesce((select p.proconfig @> array['search_path=""'] from pg_proc p
             where p.oid = to_regprocedure(f.name)), false),
  (select array_to_string(p.proconfig, ', ') from pg_proc p where p.oid = to_regprocedure(f.name))
)
  from (values ('public.mixinkey_client_id()'),
               ('public.mixinkey_set_updated_at()'),
               ('public.mixinkey_gig_venue_same_client()')) as f(name);
