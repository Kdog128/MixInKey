-- Data API grants for the recs lab's tables (20261210010000_recs_golden.sql).
--
-- Supabase no longer grants new `public` tables to the Data API roles by
-- default (https://supabase.com/changelog/45329), and
-- 20261210040000_data_api_grants.sql grants only the tables the Dec 9
-- migrations created. The golden set, its ratings and its runs came a day
-- later, so on a project with the new default even the server (service_role,
-- the secret key) gets 42501 on them and the recs lab can't load or save.
--
-- Server-only, like data_api_grants' other server-only tables: RLS is on with
-- no policies, so service_role alone. Granting what a table already has is a
-- no-op, so this is safe on a project that kept the old defaults, and safe to
-- re-run.

grant select, insert, update, delete on table
  public.recs_golden_seeds,
  public.recs_golden_ratings,
  public.recs_golden_runs
to service_role;
