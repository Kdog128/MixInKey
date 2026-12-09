# RMX (Phase 18)

**Status: decided — B, "RMX this set".** The owner chose B on 2026-12-09, with A's quantized loop rolls and echo-outs kept as an optional Studio tool on the re-edit path, and C dropped. It's built as Phase 18, after Phase 17 (the Studio). This doc becomes its design; the three readings below stay as the record of what was weighed.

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
