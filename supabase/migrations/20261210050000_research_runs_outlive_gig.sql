-- research_runs outlive their gig, so deleting a gig doesn't refund its
-- research spend.
--
-- The Dig spend caps (lib/dig/caps.ts) count today's research_runs that
-- spent (searches > 0), per visitor and site-wide. The runs were deleted with
-- their gig (on delete cascade), so creating a gig, digging and deleting it,
-- over and over through the app's own Delete gig (or the API), never
-- reached either cap: unbounded paid Perplexity research (code review,
-- Macroscope on Kdog128/MixInKey#145). Now a deleted gig's runs stay, with
-- gig_id set null, like track_reactions. lib/gigs/store.ts cancels the gig's
-- unfinished runs before deleting it, so nothing resumes them.
--
-- Schema only; no data changes. Safe to re-run.

alter table public.research_runs alter column gig_id drop not null;

alter table public.research_runs drop constraint if exists research_runs_gig_id_fkey;
alter table public.research_runs
  add constraint research_runs_gig_id_fkey
  foreign key (gig_id) references public.gigs (id) on delete set null;
