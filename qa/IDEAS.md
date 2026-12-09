# Ideas (out of scope for now)

Ideas that came up during the build but aren't part of any phase. Newest first.

- **Pro DJ Link bridge for the XDJ-XZ** (Phase 10). Playing from USB sticks, the XDJ-XZ reports which deck is on air, the loaded track, BPM and beat position over Pro DJ Link (Ethernet), not USB-MIDI. A small companion app on the laptop, on the same network as the unit, could read it with an open-source Pro DJ Link library (Beat Link, prolink-connect) and relay it to MixInKey over a local WebSocket. Then Live sync would follow club sets exactly, using track IDs instead of LOAD guesses. Out of scope: it needs a native app, and the protocol is reverse-engineered and undocumented.

- **RMX performance pads in the Studio** (Phase 18, option A). Quantized loop rolls, beat repeat, stem mute and an echo-out on the vocal, played from the keyboard or the DDJ-400 pads through Web MIDI and printed into a re-edit. Kept out of the recommended scope because it can't run on the XDJ-XZ at the club and duplicates Rekordbox's Pad FX at home. A printed version fits as a tool on the re-edit path.
