# Phase 5 report — Perform

Branch `murmur/phase-5-perform` (from `murmur/phase-4-prep`; `origin/main` had nothing new when Phase 5 started). Phase 5 is built in three passes on this branch: **5a** Perform mode core (this section), **5b** the live visualizer, crowd screen and dual view, **5c** guest requests, crowd reactions, the party playlist, Chill mode and the PR. 5b and 5c extend this report. Every number below was measured in this VM on 2026-12-09; "before" is the Phase 4 head (fda7dc6).

## 5a — Perform mode core

No migration (Phase 1's `perform_sessions` / `perform_events` carry the log; the saved-set ownership RLS can't check is checked by the server). No new dependency.

### What changed, and why

1. **Full-screen Perform mode** (`components/perform-mode/`, opened from `components/perform-launcher/perform-session.tsx`). The `/perform` launcher keeps its picker, Live sync panel and running order, and gains **Start Perform mode**: the browser's full screen plus a modal layer over the app, with `?…&mode=perform` in the URL (a reload in the booth goes straight back in; the phone's back gesture returns to the launcher). The launcher owns the session, so the controller connected there stays connected in Perform mode; **Exit** leaves the set running and the launcher says "Resume Perform mode · track 3 of 8".
   - Large type for a dark booth: now playing (cover, 48–60 px title, artist, BPM with Phase 4's tap tempo, Camelot), up next (cover, title, BPM, key, the mix badge at booth size, Phase 11's `KeyShiftNote` when the keys clash — hosted, not rebuilt — and "Then …").
   - **Elapsed and remaining** for the set either side of the arc: played tracks count as they actually played, the rest at planned lengths (`duration_ms`, which the auto-build plans with, else the planner's 6 minutes).
   - **Mix cue** on the now-playing bar: a blend of 32 / 16 / 8 / 4 bars (by the transition's mix-badge tone: easy → hard) before the planned end, at the track's tempo, never more than 40% of the track. "Start the mix in 2:22" → "Mix now · 0:36 left" (green) → "Past the planned end by 4:47" (red), or "Last track · ends in …".
   - **Back / Swap / Next / Off-plan**, big and pinned to the bottom on every screen; keys Space or → (Next), ← (Back), S (Swap), O (Off-plan), F (full screen), listed on screen. Holding a key doesn't race through the set; keys typed in the off-plan dialog or the side panel stay theirs; Escape (the browser's full-screen key) never drops the DJ out of the set. Also: **Skip it** on up next, **Play next** on any later track in the running order, **End set** (two taps) → "Set done".
   - **Off-plan**: the best-compatible tracks for right now from the gig's bench and pool and the recs engine (`POST /api/plan/candidates` through `lib/recs-client.ts`), ranked by Phase 3's "Tracks that would fit your set" rules from now playing (`rankFits`), with each pick's way back into the plan; picks that would leave a Hard Transition back into the plan sink (`lib/perform/off-plan.ts`). Not a recommendation engine. A set without a gig says its picks come from the recs engine only.
   - **Wake lock**: Screen Wake Lock while Perform mode is open, taken again whenever the tab is shown; the status chip says "Screen stays on", or "Screen may sleep · turn off auto-lock" when the browser can't.
   - Status line: wake lock, the perform log ("Log saved" / "Saving…" / "Offline · N waiting" / "Log kept in this browser"), the controller.
2. **The phases 10–18 track's controller sync, hosted** (their files unchanged). `useControllerSync` runs on the session's running order; their `LiveSyncPanel` is the side panel's Controller tab and their `DeckStrip` sits under up next once a controller is connected. A controller moving now playing (their `now_playing_changed`, or the panel's own Back/Next) becomes a step in our state machine; after our own steps we call their `setNow` so the next LOAD puts the right track on a deck. Their deck-level events go to the perform log.
3. **Perform log** (`lib/perform/model.ts`, `store.ts`, `outbox.ts`, `app/api/perform/sessions/**`). Every step, with its time: `session_started`, `track_started` (now playing changed — the played sequence), `back`, `skipped`, `swapped`, `off_plan`, `session_ended`, and from a controller `track_loaded`, `deck_started`, `transition_started`, `transition_ended`, `track_stopped` (source `controller`, deck, confidence). Routes are Zod-validated and scoped by `readVisitorClientId`; a session's gig **and saved set** must be the caller's (the open item Phase 1 noted: RLS can't check `setlists`). Ids are made in the browser and writes ignore repeats. Everything goes through a local outbox first, so a dropped connection or a database without the migration loses nothing: 503 `needs_migration` → "Log kept in this browser", uploaded on a later visit. `GET /api/perform/sessions[/:id]` reads it back for Phase 6.
4. **Live set intelligence**, as quiet chips and one strip — no pop-ups (`lib/perform/intel.ts`, `peak.ts`, `components/perform-mode/set-arc.tsx`, `intel-chips.tsx`):
   - the **colour-language arc** (Phase 3's colours from `lib/arc-colors.ts`: blue building, red peak, purple comedown) laid out in time, with **You are here**;
   - the **set progress** bar in the same colours, lit to now, "Track 5 of 8 · 61% through · Peak";
   - the **peak-hour countdown** on the venue clock in the gig's time zone; away from the gig's night it's a labelled **rehearsal clock** (the gig's start + the set's time), so practising on a Wednesday shows where Friday's peak would fall. A second chip says when the set's own peak arrives and flags it early or late against the peak hour beyond the DJ's tolerance;
   - live **set / BPM / key fatigue** — Phase 3's pacing on the tracks that actually played (for as long as they played), with peak energy judged against the whole set so a warm-up is never its own peak, the DJ's thresholds from the planner; only runs still going show. A fatigue chip opens its detail and "Find a breather / a tempo change / a key change off-plan" (the off-plan dialog filtered by the alert's contrast).

Judgment calls (also in `qa/LOG.md`):
- Phase 10's deck-level `track_started` is logged as `deck_started`, so the set-level `track_started` stays unambiguous for the review; their `now_playing_changed` isn't logged twice.
- Swap trades up next with the track after it (one press, predictable); the running order's Play next covers any other order. An off-plan pick goes in as up next, with the plan waiting behind it.
- A session starts with the first track, wherever it's started (Perform mode, the launcher's Live sync, or a controller), so the log never misses the opener.
- After an off-plan insert, a deck the controller loaded earlier keeps its old position number (the inference can't know what was physically loaded); our `setNow` resync keeps now playing right.
- The launcher's mosaic keeps animating under Perform mode (the app shell isn't ours to pause per page); 5b's visualizer should pause it.

### Before/after pairs

Both sides in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-5 --pairs --base-mock --base-dir=/home/murmur/wt-phase5-before --base-ref=origin/murmur/phase-4-prep`; scenes in `qa/scenes.mjs`). Every Perform mode state is new, so they share one "before": the Phase 4 launcher on the same gig, which is also what `?mode=perform` showed there. Perform mode rows use a fake `navigator.wakeLock` (headless Chromium refuses the real one) and a fake DDJ-400 for the controller row. Each composite was inspected before upload.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | Perform mode, one before (the Phase 4 launcher) against six afters: the launcher's Start Perform mode; warm-up 2½ min in (start the mix in 2:22, peak hour in 2 h 28 min on the rehearsal clock, your peak in 17 min — 2 h 11 min early for it); the peak driven by a DDJ-400 through five blends, deck strip live, Mix now, an off-plan pool pick up next; a long warm-up past the planned end with a live BPM-fatigue chip (32 min at 128–132 BPM) opened; the off-plan dialog for "a tempo change"; the side panel's running order with a skipped track | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/18221337-b185-43a7-bffd-7762121240c5 |
| 02 | Perform mode on a phone: stacked dashboard, short status chips, the arc under the timers, Mix now, Back / Swap / Off-plan / Next pinned within thumb reach (before: the Phase 4 launcher on the phone) | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/f0346ca9-429e-41e5-b972-283c155a36b3 |

Not pictured separately (inside 01, or not visual): the Controller tab (the phases 10–18 Live sync panel as it already looks on the launcher), "Set done", "Log kept in this browser" (e2e), the shortcut behaviour (e2e).

### Numbers

| Check | Before (Phase 4) | After (5a) |
| --- | --- | --- |
| Vitest | 1098 passed + 2 todo | 1158 passed + 2 todo |
| e2e (`pnpm test:e2e`, mock mode, own server) | 48 | 53 (+5 in `qa/e2e/perform-mode.test.mjs`) |
| `pnpm test:db` | 187 | 189 (the log's whole vocabulary × both sources accepted through RLS; another visitor can't touch it) |
| `lib/perform` statement coverage (pure modules) | — | `state` 98.6%, `timing` 100%, `peak` 100%, `intel` 100%, `outbox` 93.5%, `store` 84.6% (the React hooks are covered by e2e) |
| `pnpm lint` | 0 errors, 19 warnings | 0 errors, 19 warnings |
| `tsc` | 3 (compatibility-card) | 3 (compatibility-card) |
| Capture walk (`qa/capture.mjs`, both viewports) | 38 ok | 40 ok (+ Perform mode), 0 failed, 2 skipped (Review); console errors 6, all the known recently-played 401s |

### Not verified for real

A real DJ controller (the DDJ-400 is a fake Web MIDI port replaying Pioneer's byte stream), a real booth screen's wake lock (headless Chromium refuses it; Perform mode's handling is tested against a fake), the browser's full screen in headless Chromium, and the live perform log against production Supabase (mock DB and the local Postgres in `pnpm test:db` only).
