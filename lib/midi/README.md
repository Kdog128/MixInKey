# lib/midi — controller sync

Follows a planned set from a DJ controller over Web MIDI. It works out which deck the room hears, advances now-playing and up-next, and logs timed events for `perform_events`. Phase 10.

Used by the Set Planner's **Live sync** panel (`components/perform/live-sync-panel.tsx`) and the `DeckStrip` (`components/perform/deck-strip.tsx`). Perform mode (Phase 5) will use the same hook and strip.

| Module | What it does | Key exports |
| --- | --- | --- |
| `mapping.ts` | MIDI bytes → controls. Holds the built-in DDJ-400 map and learn mode. | `parseMidi`, `readControl`, `DDJ_400`, `DDJ_400_POSITION_QUERY`, `builtInMapping`, `LEARN_CONTROLS`, `bindingFromMessage`, `learnFrom`, `withBinding`, `isCompleteMapping`, `load/saveLearnedMapping` |
| `mixer.ts` | Deck transport (Rekordbox rules), levels, and the live-deck inference with its confidence score. | `applyControl`, `deckLevel`, `readLive`, `confidenceLabel`, `SILENT_LEVEL`, `SWITCH_MARGIN`, `OVERRUN_MS` |
| `sync.ts` | Set tracking: LOAD assigns the next set position, a deck going live advances now-playing, and every step emits `PerformEvent`s. | `applyEvent`, `setNowPlaying` (manual override), `upNext`, `refresh`, `restartSync`, `remapSync` (the running order changed), `describePerformEvent`, `PerformEvent` |
| `web-midi.ts` | Browser access: support check, input list, listening to an input (closing the port when done), watching devices, message timestamps, SysEx sending. | `webMidiSupported`, `listInputs`, `listenToInput`, `watchPorts`, `messageTime`, `sendSysex` |
| `use-controller-sync.ts` | The React hook that composes everything above. | `useControllerSync`, `ControllerSync` |

Everything except the hook and `web-midi.ts` is pure, and is unit-tested in `midi.test.ts` with real DDJ-400 byte streams (`ddj-400.fixture.ts`). `qa/e2e/live-sync.test.mjs` drives the panel in a browser through a fake Web MIDI port (`pnpm test:e2e`, against `pnpm dev:mock`).

**Limits:** MIDI says what was pressed and moved, not what Rekordbox plays. The inference assumes LOAD puts the next planned track on the deck, and it trusts its own play/pause toggles. Confidence reflects that. See `docs/CONTROLLERS.md` for hardware notes.
