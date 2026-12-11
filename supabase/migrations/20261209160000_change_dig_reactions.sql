-- Retired before release: Dig reactions and the learning they carry are saved
-- by recs_record_reaction (20261210020000), in one transaction with What's
-- Next's, and the graveyard's thaw goes through it too
-- (lib/graveyard/archive-store.ts thawTrack).
--
-- Earlier drafts of this file (and of 20261209180000) added thaw_track() and
-- change_dig_reactions(), which replayed the learned scores from Dig's
-- reactions alone; next to What's Next learning into the same scores, that
-- would erase what it learned. This drops whichever of them was applied.
--
-- Drops only functions this branch's drafts created. Safe to re-run.

drop function if exists public.thaw_track(text, uuid[], text, timestamptz, jsonb);
drop function if exists public.thaw_track(text, uuid[], text, uuid[], jsonb);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, jsonb);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer);
drop function if exists public.change_dig_reactions(text, uuid[], jsonb, text, uuid[], jsonb, text, integer, jsonb);
