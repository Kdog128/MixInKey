-- Dig: one dig or re-dig at a time per gig.
--
-- startResearch (lib/dig/research.ts) checked for an active run and inserted
-- a new one in separate requests, so two simultaneous starts (a double
-- submit, two tabs) both created a run: both searched (each counted against
-- the daily caps) and both verified into the same pool, past 50.
--
-- start_research_run(client_id, gig_id, run) does the check and the insert
-- under a per-gig advisory lock: when the gig's latest dig or re-dig
-- (refills don't count; startResearch supersedes them) is queued or running,
-- it answers that run with created = false and inserts nothing; otherwise it
-- inserts `run` (client_id and gig_id forced to the arguments; columns the
-- object leaves out take their defaults) and answers it with created = true.
-- The gig must be the visitor's. Answers { created, run }. Service role only.
--
-- A function rather than a unique index: building one fails if production
-- already holds two active runs for a gig, and cancelling them first would
-- change existing rows, which these migrations don't do.
--
-- Additive: one new function. Safe to re-run.

create or replace function public.start_research_run(p_client_id text, p_gig_id uuid, p_run jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  active public.research_runs;
  created public.research_runs;
  row_ jsonb;
  cols text;
begin
  if p_client_id is null or p_gig_id is null or p_run is null or jsonb_typeof(p_run) <> 'object' then
    raise exception 'start_research_run: a visitor id, a gig id and the run are required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.gigs g where g.id = p_gig_id and g.client_id = p_client_id) then
    raise exception 'start_research_run: the gig is not this visitor''s' using errcode = '23503';
  end if;
  if coalesce(p_run ->> 'kind', 'dig') = 'refill' then
    raise exception 'start_research_run: refills start elsewhere' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('mixinkey:dig:' || p_gig_id::text, 0));

  select r.* into active
    from public.research_runs r
   where r.gig_id = p_gig_id and r.client_id = p_client_id and r.kind <> 'refill'
   order by r.created_at desc
   limit 1;
  if found and active.status in ('queued', 'running') then
    return jsonb_build_object('created', false, 'run', to_jsonb(active));
  end if;

  row_ := (p_run - 'id' - 'created_at' - 'updated_at') || jsonb_build_object('client_id', p_client_id, 'gig_id', p_gig_id);
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
    from pg_attribute a
   where a.attrelid = 'public.research_runs'::regclass and a.attnum > 0 and not a.attisdropped and row_ ? a.attname;
  execute format('insert into public.research_runs (%1$s) select %1$s from jsonb_populate_record(null::public.research_runs, $1) returning *', cols)
    into created using row_;
  return jsonb_build_object('created', true, 'run', to_jsonb(created));
end
$$;

comment on function public.start_research_run(text, uuid, jsonb) is
  'Dig: creates a gig''s dig or re-dig unless one is already queued or running (then answers that one), under a per-gig lock. Service role only.';

revoke all on function public.start_research_run(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.start_research_run(text, uuid, jsonb) to service_role;
