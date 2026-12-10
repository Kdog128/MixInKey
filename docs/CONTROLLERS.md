# Controllers and Live sync

Live sync reads your controller over Web MIDI while you play, and moves MixInKey's now-playing and up-next to match. It lives on the **Perform** page (`/perform`): pick a set there, or press **Perform this set →** in the Set Planner. Full-screen Perform mode will host the same panel once it ships. Back and Next always override it.

## What you need

- **Chrome or Edge on a computer.** Safari has no Web MIDI. Firefox needs a site permission add-on.
- **The controller plugged into the same computer.** The browser asks once for MIDI access. **Read positions** asks a second time, for SysEx, which the DDJ-400 position query needs.
- **Rekordbox can stay open.** On macOS several apps can read one MIDI device at once, so Rekordbox and the browser both see the DDJ-400. On Windows, older MIDI drivers give one app exclusive access. If the panel shows nothing while Rekordbox runs, that's why; Windows 11's multi-client MIDI service removes the limit.

## How it decides which deck is live

| Input | DDJ-400 message | Used for |
| --- | --- | --- |
| PLAY/PAUSE | note 0x0B, ch 1 (deck 1) / ch 2 (deck 2) | play state: each press toggles it, like Rekordbox |
| CUE | note 0x0C, ch 1 / ch 2 | during playback, back to the cue point and paused; held while paused, a preview |
| LOAD | note 0x46 / 0x47, ch 7 | puts the next planned track on that deck. Ignored while the deck plays (Rekordbox's load lock). |
| Channel fader | CC 0x13 (MSB; LSB 0x33 ignored), ch 1 / ch 2 | deck level |
| Crossfader | CC 0x1F (MSB; LSB 0x3F ignored), ch 7 | deck level, constant-power curve |
| Position query | SysEx `F0 00 40 05 00 00 02 06 00 03 01 F7` | asks the DDJ-400 to report every fader position |

These come from Pioneer's DDJ-400 MIDI message list, cross-checked against the open-source Mixxx DDJ-400 mapping, since Pioneer's site blocks downloads from the build VM. SHIFT-layer buttons send different notes, so SHIFT+PLAY isn't a play press.

- **Live deck:** a deck is audible when it's playing and its fader × crossfader level is over 10%. The live deck is the louder audible one. During a blend it only switches once the other deck is 15% louder, so it doesn't flicker at the crossover.
- **Now playing** advances when the live deck changes to one holding a newer set track.
- **Logged events** (exact MIDI timestamps): track loaded, track started (first audible), blend started, now playing changed, blend ended, track out.
- **Confidence** falls:
  - mid-blend, when the decks are close in level
  - until each fader and the crossfader has been read (move them once, or press **Read positions** on a DDJ-400)
  - when a deck has played 20 seconds past its track's length, which probably means it ended on its own

## Any other controller: learn mode

Open **Learn controls**, press **Learn** next to a control, then press or move it on the controller. Nine controls are needed: Play, Cue, Load and the channel fader for each deck, plus the crossfader. The mapping is saved in this browser. **Last message** shows every MIDI message as it arrives, so the panel doubles as a MIDI monitor.

## XDJ-XZ

What to expect, and how to check it on the unit. I couldn't test real hardware from the build VM, so treat this as a checklist, not a result.

1. **As a USB controller for a laptop** (Rekordbox Performance mode, or MIDI mode for other software), the XDJ-XZ sends MIDI for its buttons, jogs and faders. Connect it, open Live sync, then **Learn controls**, and move a channel fader. If **Last message** changes, learn the nine controls and Live sync works the way it does on the DDJ-400. The XDJ-XZ's message numbers aren't built in yet, because I don't have its MIDI message list. One learned mapping covers it.
2. **Standalone from USB sticks**, the normal club setup, the players don't report what they're doing over USB-MIDI. The unit's state (which deck is on air, the loaded track, BPM, beat position) goes out over **Pro DJ Link**, Pioneer's Ethernet protocol. A browser can't read it. That needs a small companion app on the laptop, which is out of scope and noted in `qa/IDEAS.md`.
3. **Until then, at the club:** use Back and Next in MixInKey by hand. The session log still records your timings.
