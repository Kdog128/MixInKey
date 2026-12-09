# lib/visualizer — the live visualizer

Perform mode's visualizer and the crowd screen's (Phase 5b). Pure modules are unit-tested; `engine.ts` and `audio.ts` run in the browser. The React side is `components/visualizer/` (the `Visualizer` host, the presets, the audio-source hook, Perform mode's Visuals tab).

| Module | What it does |
| --- | --- |
| `settings.ts` | Preset ids and labels, audio sources in priority order (mic / line-in → preview → BPM clock), `VisualizerSettings` (safe mode on by default). |
| `dsp.ts` | FFT + `magnitudes`, `analyserModel` (the Web Audio analyser's smoothing and dB mapping, for tests), `bandLevels` (bass / low-mid / high), `rms`, `spectralFlux`, `OnsetDetector` (adaptive threshold). |
| `clock.ts` | The BPM clock (epoch-ms origin, so windows and devices agree), `resync` / `tapClock` for tap to resync, `beatPulse`. |
| `beat.ts` | `BeatTracker`: onsets pull the clock into line (phase-locked loop, tempo from steady intervals); without reliable onsets the clock keeps the beat. |
| `safety.ts` | Photosensitivity-safe mode: `FlashGuard` / `FlashLimiter` cap measured luminance changes so no second holds more than 3 flashes, per screen region. |
| `palette.ts` | The set's energy curve → colours and intensity (the planner's colour language), cover colours (`artworkPalette`). |
| `perf.ts` | `FrameGovernor` (render scale and detail follow frame times), `renderSize` (1080p pixel budget), `frameStats`. |
| `engine.ts` | `VisualizerEngine`: analyser → bands/onsets → beat → preset → safety probe → dim overlay, each frame; stats on the host's `data-*`. |
| `audio.ts` | Microphone (voice processing off) and preview inputs on one `AudioContext`; the input list for the picker. |
| `use-running.ts` | Whether a visualizer runs in this window (the artwork mosaic pauses). |

The crowd screen's sync lives in `lib/crowd/`.
