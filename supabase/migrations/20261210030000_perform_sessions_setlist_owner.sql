-- perform_sessions: a session may point only at the caller's own saved set.
--
-- The policy from 20261209020200_cycle_perform.sql checked that gig_id is the
-- caller's gig but not that setlist_id is the caller's set, so an anon-key
-- request with its own x-client-id could start (or move) a session onto
-- another visitor's setlist id. The row was still the caller's, and RLS on
-- the set kept it unreadable through it; this closes the cross-visitor link
-- (code review api-9). Same check as mashup_ideas' policy.
--
-- Replaces the policy; no data changes. Safe to re-run. The app's server
-- routes use the service role and aren't affected.

drop policy if exists perform_sessions_visitor on public.perform_sessions;

create policy perform_sessions_visitor on public.perform_sessions
  for all to anon, authenticated
  using (client_id = public.mixinkey_client_id())
  with check (
    client_id = public.mixinkey_client_id()
    and (
      gig_id is null
      or exists (select 1 from public.gigs g where g.id = gig_id and g.client_id = public.mixinkey_client_id())
    )
    and (
      setlist_id is null
      or exists (select 1 from public.setlists s where s.id = setlist_id and s.client_id = public.mixinkey_client_id())
    )
  );
