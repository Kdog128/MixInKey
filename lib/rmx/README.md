# lib/rmx — RMX this set

Phase 18 (`docs/RMX_PROPOSAL.md`, option B). Finds the moments in a planned set where a key shift, an edit or a mashup would make it better, and ranks them. The Set Planner's RMX panel (`components/rmx/rmx-panel.tsx`) renders them; anything that needs prep opens the Studio with a `StudioTask`, read by `components/studio/rmx-task-banner.tsx`.

| Module | What it does | Key exports |
| --- | --- | --- |
| `moments.ts` | Finds and ranks moments: clash rescue, energy lift, extended edit, trim and mashup drop. Uses `lib/key-shift.ts` for shifts and energy moves (pure). Also builds and parses the Studio task link (`/studio?task=…`, names and numbers only), which Phase 16's mashup ideas reuse (`source: "mashups"`). | `findRmxMoments`, `RmxMoment`, `RmxTrack`, `StudioTask`, `studioTaskHref`, `parseStudioTask`, `taskTrackMismatch`, `RADIO_EDIT_MS`, `LONG_TRACK_MS`, `PLATEAU_TRACKS`, `MAX_MASHUP_MOMENTS` |
| `status.ts` | Prep status per moment ("done" or "dismissed") in this browser's localStorage. It moves to a table once sets belong to gigs. | `useMomentStatus`, `saveStatus`, `MomentStatus` |

Moment ids depend on kind, set positions and track ids, so status survives reloads and goes stale when the set changes around a moment.

Tests: `moments.test.ts` (Vitest) and `qa/e2e/rmx.test.mjs` (the panel in mock mode, then a task opening the Studio).
