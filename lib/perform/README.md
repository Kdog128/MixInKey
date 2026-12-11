# lib/perform — Perform mode

Full-screen Perform mode (Phase 5a of the DJ set cycle): the set at the decks, its timed perform log, and live set intelligence. The UI is `components/perform-mode/`, opened from the `/perform` launcher (`components/perform-launcher/perform-session.tsx`), which owns the session so the launcher's Live sync panel and Perform mode share one controller connection.

| Module | What it does | Key exports |
| --- | --- | --- |
| `state.ts` | The set state machine, pure. Running order = played, now playing, still to come; Next / Back / Swap / Play next / Skip / go to / off-plan / end, each emitting log events. | `perform`, `initialPerformState`, `toPerformTrack`, `playingIndex`, `upNextIndex`, `PerformState`, `PerformTrack`, `PerformAction` |
| `timing.ts` | Elapsed / remaining from planned lengths (`duration_ms`, else the planner's 6 minutes) and the mix cue: 32 / 16 / 8 / 4 bars before the end by mix-badge tone. | `setClock`, `mixCue`, `trackMs`, `blendBars`, `formatDuration` |
| `peak.ts` | The venue clock (real on the gig's night, a rehearsal clock = gig start + set time otherwise) and where it falls against the gig's start / peak / end. | `venueClock`, `gigMoment`, `formatMinutes`, `PEAK_HOUR_MINUTES` |
| `intel.ts` | The set laid out in time for the colour-language arc with "you are here", the set's own peak, live fatigue (Phase 3's `pacingAlerts` on what actually played, peak judged against the whole set). | `setTimeline`, `setPeak`, `liveFatigue` |
| `off-plan.ts` | Ranks pool / bench / recs-engine candidates from now playing (Phase 3's `rankFits`) and sinks picks with a hard way back into the plan. Not a recommendation engine. | `rankOffPlan`, `OffPlanPick` |
| `model.ts` | The log's vocabulary, track snapshots, Zod schemas for the API, and the adapter from the phases 10–18 track's controller events. | `PERFORM_EVENT_TYPES`, `PerformLogEvent`, `controllerLogEvent`, `createSessionSchema`, `appendEventsSchema`, `updateSessionSchema` |
| `store.ts` | Server data access for `perform_sessions` / `perform_events`, per `client_id`, gig **and** saved set ownership checked, idempotent on browser-made ids. | `createSession`, `listSessions`, `getSession`, `updateSession`, `appendEvents` |
| `outbox.ts` | The browser's queue of session starts, events and ends (localStorage) and the flush that uploads them in order. | `flushOutbox`, `enqueue`, `pendingCount`, `LogStatus` |
| `shortcuts.ts` | Which key presses are Perform and Chill mode's shortcuts: not typed into a field, not with a modifier, and not Space on a button reached with Tab (Space presses it). Clicked buttons keep Space as the shortcut. | `isShortcut`, `useTabFocus`, `tabFocusTracker` |
| `use-perform-log.ts` | One log writer per tab: records into the outbox, flushes, retries, exposes the status; `flushPerformLog` uploads now (the post-set review calls it first). | `recordPerformLog`, `flushPerformLog`, `usePerformLog` |
| `use-perform-session.ts` | One set at the decks: state + log + `useControllerSync` kept in step; the live state survives a reload. | `usePerformSession`, `PerformSessionApi` |
| `use-screen.ts` | Screen Wake Lock (re-taken when the tab is shown again, one request at a time) and the Fullscreen API. | `useWakeLock`, `holdWakeLock`, `useFullscreen`, `enterFullscreen` |

## The perform log

`perform_sessions` (one per set played, with the plan snapshot) and `perform_events` (Phase 1's migration `20261209020200_cycle_perform.sql`; no new migration). Routes, all Zod-validated and scoped by `readVisitorClientId`:

- `POST /api/perform/sessions` — `{ id, gig_id?, setlist_id?, plan, started_at }`; 404 unless the gig and the saved set are the caller's; a retry answers the same session.
- `GET /api/perform/sessions[?gig=<id>]` — the visitor's sessions with `plan_length` and `event_count`.
- `GET /api/perform/sessions/<id>` — `{ session, events }`, events in time order.
- `PATCH /api/perform/sessions/<id>` — `{ status, ended_at? }`; ending a Perform-mode session that names a gig moves the gig to played (Phase 6).
- `POST /api/perform/sessions/<id>/events` — up to 100 `{ id, type, at, position, from_position, deck, source, confidence, spotify_id, track, payload }`; an id already logged is left as it was.

Event types: `session_started`, `track_started` (a track became now playing — the played sequence is these in order), `back`, `skipped`, `swapped`, `off_plan`, `session_ended`; and from a connected controller (source `controller`, with deck and confidence) `track_loaded`, `deck_started` (Phase 10's deck-level `track_started`, renamed so it can't be read as now playing), `transition_started`, `transition_ended`, `track_stopped`. Phase 10's `now_playing_changed` drives the set state, which logs it as `track_started` with the controller's deck and confidence. Phase 5c adds `request_accepted` (an accepted guest request went in at `position`, payload `{ request_id, score, guest }`; its later `track_started` carries `request_id`), `crowd_reaction` (a batch of guest taps on the playing track, source `crowd`, payload `{ counts }`) and `queued` (Chill mode), and the `request` step (`requestStep`, shared with Chill mode). See `lib/requests/README.md`.

Everything is written to the outbox first, so a dropped connection or a database without the migration (503 `needs_migration` → "Log kept in this browser") loses nothing; the next flush or visit uploads it. When the browser's storage is full or blocked, the sessions it refused are held in memory for the page view, over what storage holds (other tabs' entries stay visible and are never written away), so they still upload; a reload before then loses them.

## Tests

Vitest next to each pure module and `app/api/perform/perform-routes.test.ts` (mock DB, ownership, idempotency, needs-migration). `qa/e2e/perform-mode.test.mjs` drives the real UI: keys and buttons, chips, wake lock (fake `navigator.wakeLock`), off-plan, the log read back through the API, the needs-migration fallback, a fake DDJ-400 and the phone layout.
