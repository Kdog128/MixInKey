-- DJ set cycle, Phase 2 (Dig): durable research state on research_runs.
--
-- Adds four columns to public.research_runs (Phase 1, part 2 of 4):
--   * candidates   jsonb     the research candidates the run extracted (or
--                            copied from the brief cache), in verification
--                            order. The worker verifies them a chunk at a
--                            time, so a run resumes after its worker dies.
--   * cursor       integer   candidates[0 .. cursor) are processed.
--   * searches     smallint  Perplexity calls this run spent. The daily caps
--                            count runs with searches > 0; brief-cache hits
--                            and bench refills from the recommendation engine
--                            spend nothing.
--   * cached_from  uuid      the succeeded run whose candidates were reused
--                            (result caching per normalized brief).
-- Plus a partial index for the global daily cap and an index on cached_from
-- (every foreign key on the cycle tables is indexed).
--
-- Add-only: new nullable-or-defaulted columns and an index; nothing existing
-- is altered or dropped. RLS is unchanged (the table's visitor policy covers
-- the new columns). claim_research_run() returns `research_runs.*`, so it
-- returns the new columns too.

alter table public.research_runs
  add column if not exists candidates jsonb not null default '[]'::jsonb,
  add column if not exists cursor integer not null default 0 check (cursor >= 0),
  add column if not exists searches smallint not null default 0 check (searches >= 0),
  add column if not exists cached_from uuid references public.research_runs (id) on delete set null;

comment on column public.research_runs.candidates is
  'Research candidates (artist, title, mix, web BPM/key, sources, why it fits, wildcard), in verification order.';
comment on column public.research_runs.cursor is
  'Candidates before this index have been verified or rejected.';
comment on column public.research_runs.searches is
  'Perplexity calls spent by this run; the daily caps count runs with searches > 0.';
comment on column public.research_runs.cached_from is
  'Run whose candidates this run reused (brief cache hit); null when it researched itself.';

-- Global daily cap: runs that spent, by creation time.
create index if not exists research_runs_spent_created_at_idx
  on public.research_runs (created_at)
  where searches > 0;

create index if not exists research_runs_cached_from_idx
  on public.research_runs (cached_from)
  where cached_from is not null;
