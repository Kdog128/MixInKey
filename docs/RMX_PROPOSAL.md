# RMX (Phase 18)

**Status: built in Phase 18 (B, "RMX this set"), design done.** The owner chose B on 2026-12-09, with A's quantized loop rolls and echo-outs kept as an optional Studio tool on the re-edit path, and C dropped. "Built" at the end says what shipped and what waits for other phases; the three readings stay as the record of what was weighed.

You asked for an "RMX" feature connected to everything else. Here are three readings, judged against your real workflow: plan in MixInKey, practice on the DDJ-400 with Rekordbox, play the club from a USB stick on the XDJ-XZ.

## A. RMX mode in the Studio: live remix effects on stems

A performance surface on top of the Phase 17 stems: loop rolls, beat repeat, stem mute/solo, filter sweeps and an echo-out on the vocal, all quantized to the beat grid. You'd play it from the keyboard or from the DDJ-400's pads through the Phase 10 Web MIDI layer, in the spirit of Pioneer's RMX-1000. Takes are printed to WAV.

- **Good:** the most fun of the three, and it reuses the stems and MIDI work directly.
- **But:** it competes with what Rekordbox already does on the DDJ-400 (Pad FX, Beat FX, track separation), and it can't run on the XDJ-XZ at the club. Its only output that reaches the club is a printed WAV, which is a re-edit by another route. It also needs a low-latency audio engine in the browser, which is the riskiest code in the whole run.

## B. "RMX this set": find the moments worth an edit, then prep them (chosen)

One button on a planned set. It scans every transition and track and proposes **RMX moments**: places where an edit, a mashup or a key shift would make the set better. Each moment opens the tool that makes it.

| Moment | Trigger | Fix it proposes | Built from |
| --- | --- | --- | --- |
| Clash rescue | a red transition | shift the incoming key, or lay the incoming acapella over the outgoing instrumental | Phase 11, Phase 16 |
| Energy lift | a plateau or a set-fatigue alert | a +2 jump, or a drum-only intro to punch in | Phase 11 energy moves, Phase 17 |
| Mix window | an intro or outro too short to blend | extend it by looping bars | Phase 17 |
| Slot fit | a track longer than its slot, or a long breakdown | cut the breakdown, or make a radio-to-extended edit | Phase 17 |
| Mashup drop | a saved mashup idea whose tracks line up here | place it, with the bar to drop the hook on | Phase 16, Phase 17 AI assist |

- **Ranking:** impact first (fixing a red transition beats polish), then prep effort (a key shift needs none; an edit needs studio time), then whether you own the file (Phase 4 library match).
- **Where it shows up:** RMX chips on Set Planner rows and the Energy Arc; an "RMX prep" block in the Prep checklist; the Studio opening with the right tracks and sections loaded; and a one-line cue in Perform mode's up-next ("Drop the acapella at bar 33").
- **Rules:** suggestions only, and you confirm every edit. Audio stays in the browser under the Phase 17 rules. Exports are WAVs named with BPM and key, so they go to Rekordbox and onto the USB.
- **Data:** one add-only table, `rmx_moments` (set or gig, position, kind, payload, status: suggested / accepted / prepped / dismissed), with RLS by `client_id`.

**Why B:** it's the only reading that connects all of this. It turns phases 11, 16 and 17 into one prep workflow, and everything it produces ends up on the USB stick that goes into the XDJ-XZ. It's mostly composition of parts already being built, not a new engine. It also degrades well: with only Phase 11 merged, it still rescues clashes and suggests energy moves.

## C. Remix requests from guests

Extend the Phase 5 QR request page so guests can ask for a "house edit of X" or "the acapella over this". MixInKey looks for existing remixes, edits and acapellas (Phase 16 research on Beatport). If none exist, it queues a studio task for after the gig.

- **Good:** crowd engagement, and it reuses the request queue.
- **But:** in a club you can't make an edit mid-set, so most requests become "found an existing remix" or homework. It also overlaps heavily with the plain request flow. That's low value for the extra moderation surface.

## Decision

**B, "RMX this set", is the scope**, as recommended. Phase 18 builds it on top of Phase 17.

- **Kept from A:** quantized loop rolls and echo-outs, printed into an edit, as an optional Studio tool on the re-edit path (bar-length loop roll on a chosen bar; an echo-out tail on the vocal or the whole mix at a cut). They're print-to-WAV tools, not a live performance surface.
- **Dropped:** C (guest remix requests), and the rest of A's live engine (beat repeat, stem mute/solo pads, live filter sweeps).

## Built (Phase 18)

What shipped, against the design above. Code: `lib/rmx/` (see its README), `components/rmx/rmx-panel.tsx`, `components/studio/rmx-task-banner.tsx`.

- **RMX this set** is a panel on the Set Planner, under the track list. It ranks moments by impact, then no-prep fixes before Studio work, then set order. It shows the top 5, with **Show all**.
- **Moments:**
  - **Clash rescue:** a key shift from Phase 11 when one of ±3 semitones fixes it. Otherwise the incoming vocal goes over the outgoing instrumental in the Studio.
  - **Energy lift:** after 4+ tracks in a row within 1 BPM, in the same or relative key, a Phase 11 energy move by key shift. Otherwise a 16-bar drum-only intro.
  - **Extended edit:** a radio edit (under 4½ minutes) gets a radio → extended re-edit.
  - **Trim:** a track over 8 minutes gets its breakdown cut to 8 bars.
  - **Mashup drop:** the 3 neighbouring pairs in the same or relative key closest in tempo (within 3%).
- **Prep:**
  - Each moment can be marked **Got it** (no-prep fixes) or **Mark prepped**, and dismissed or restored. The counter reads "n to prep · n done".
  - **Open in Studio** sends a task in the URL (names, BPM and key only, never audio). The Studio says which of your files goes on which deck and warns when a loaded file's BPM or key doesn't match the set. It applies the task's preset only when you press the button.
- **Kept from A** (Studio → Re-edit, on any track):
  - **Roll into the drop:** a 1-beat loop roll on the bar two before the drop, then a ½-beat roll on the bar before.
  - **Echo-out ending:** ends the track after the bar before the outro, with a 2-bar echo tail on the vocal stem (or the whole mix without stems).
  - Both are printed into the exported WAV and show in the arrangement strip.

**Not built yet, and why:**

| Design item | Now | Waits for |
| --- | --- | --- |
| `rmx_moments` table | Status lives in this browser (localStorage), keyed by a stable moment id. No migration in this phase. | Sets that belong to gigs (0–9 track, Phase 1) |
| Mix window (short intro or outro) | The planner doesn't know a track's structure until the file is in the Studio, so radio edits stand in for it. | Per-track structure saved from the Studio |
| Slot fit | A fixed 8-minute threshold. | Slot lengths on gigs (Phase 1) |
| Mashup drop from saved ideas | Same-key neighbours in the set. | Phase 16 (saved mashup ideas) |
| Ranking by whether you own the file | — | Phase 4 library match |
| Chips on rows and the Energy Arc, the Prep checklist block, and the Perform up-next cue | The panel. Set Planner rows already carry Phase 11 key-shift chips. | Prep checklist (0–9 track), Perform mode (Phase 5) |
| The Studio loading the files itself | You drop your own files; the Studio checks them against the set. | Phase 4 library match (local file handles) |

