# Changelog

User-facing changes, newest first. Each entry names the phase and its PR. Nothing here is merged yet; every phase ships as its own open PR.

## Unreleased

### Phase 11 — Key-shift suggestions

- **Compatibility:** a new **Key Shift** card under the Mixing Tip. When two keys clash, it names the smallest pitch shift (key lock on) that makes them mix, e.g. "Shift Track 2 +1 semitone, then 4A → 5A is an energy boost." It also shows what the same move costs on the pitch fader with key lock off (percent, resulting BPM and the DDJ-400/XDJ-XZ tempo range it needs) and how far a key-lock-off beatmatch drags the key on its own.
- **Energy moves** (optional, behind a toggle on the Key Shift card): +1 boost, +2 jump, +7 lift, −1 cool and −2 drop, each with the shift that lands Track 2 there.
- **Set Planner:** a clashing transition gets a "Shift −1 → 9A" chip under its mix badge (full advice on hover or keyboard focus); on phones the advice shows as a line under the row.
- Shifts are capped at ±3 semitones; past that the card says to use a bridge track instead.
