# lib/studio — mashup and re-edit studio

The `/studio` page (Phase 17): split two tracks into stems in the browser, lay track A's vocal on track B's instrumental (tempo- and key-matched), re-edit either track on its bar grid, and export WAVs for Rekordbox. It also takes Studio tasks from the Set Planner's RMX moments (`lib/rmx`) and from saved mashup ideas (`lib/mashups`); `StudioTask.source` names which in the banner. Audio never leaves the browser. The AI assist sends only song structure (sections, bars, BPM, key) to `/api/studio/suggest`.

| Module | What it does | Key exports |
| --- | --- | --- |
| `separation.ts` | Demucs-style overlap-add over the model's fixed 7.8 s segments (pure). | `segmentOffsets`, `segmentWeight`, `overlapAdd`, `addWeight`, `normalizeOverlap`, `STEM_NAMES` |
| `separator.worker.ts` / `separator.ts` / `separator-protocol.ts` | The HTDemucs ONNX model in a module worker (onnxruntime-web: WebGPU on a real GPU, else multi-threaded WASM). | `separateStems`, `STEM_MODEL`, `Stems` |
| `model-download.ts` | The model's bytes for the worker: pinned, checked against its SHA-256 and kept in Cache Storage when there's room (a full or missing cache doesn't stop separation). | `modelBytes` |
| `stems-cache.ts` | Stems in IndexedDB by file hash (16-bit, last 3 tracks; eviction reads keys only, in the write's transaction). | `fileHash`, `loadStems`, `saveStems` |
| `audio.ts` | Decode a picked file to 44.1 kHz stereo; mix; `AudioBuffer`s. | `decodeAudioFile`, `mixStereo`, `toAudioBuffer` |
| `grid.ts` | Bar grid and downbeat estimation (pure). | `BeatGrid`, `barToSeconds`, `estimateDownbeat`, `shiftGrid`, `energyEnvelope` |
| `structure.ts` | Sections from per-bar stem layers (pure). | `barProfiles`, `detectSections`, `Section` |
| `mashup.ts` | Tempo match (straight, double or half time) and the vocal key shift (via `lib/key-shift.ts`); placement in samples, and the bars of B the stretched vocal covers (pure). | `tempoMatch`, `vocalKeyShift`, `placementSamples`, `barsOnB`, `vocalRegion`, `Placement` |
| `edits.ts` | Re-edits as an edit list (extend intro or outro, cut, drum-only intro, quantized loop roll, echo-out ending), plus their arrangement and render, each deck's edits kept under its own file hash, and which edits need stems first (pure). | `arrange`, `renderArrangement`, `radioToExtended`, `rollIntoDrop`, `echoTail`, `drumLoopBars`, `EditOp`, `DeckEdits`, `editsFor`, `withEdits`, `editNeedsStems`, `editBlockedReason` |
| `stretch.ts` | Time-stretch and pitch-shift with formant compensation (Signalsmith Stretch, offline AudioWorklet). | `stretch` |
| `mix.ts`, `render.ts` | Mixing, the peak limiter, the mashup and edit renders, the WAV download. | `renderMashup`, `renderEdit`, `downloadWav` |
| `wav.ts`, `naming.ts` | 16/24-bit WAV with INFO tags; export names with BPM and key; m:ss times (pure, import-free). | `encodeWav`, `exportFileName`, `minutesSeconds` |
| `assist.ts` | Assist input and output schemas, validation, rule-based ideas, and which input a response belongs to (pure). | `AssistInputSchema`, `validateSuggestions`, `ruleBasedSuggestions`, `assistInputKey`, `currentSuggestions` |
| `fixtures.ts` | Synthesized test songs with a known BPM, key and arrangement (import-free). | `renderFixture`, `STUDIO_FIXTURES` |
| `use-studio-track.ts`, `use-track-analysis.ts`, `use-preview.ts` | Page hooks: a deck, its grid and sections, the preview voice. | `useStudioTrack`, `useTrackAnalysis`, `usePreview`, `previewVoice`, `playsDeck` |
| `load-gate.ts` | Which of a deck's overlapping file loads may still write: the latest, and none after a clear (pure). | `loadGate` |

Tests: `separation.test.ts`, `studio.test.ts` and `assist.test.ts` (Vitest), plus `qa/e2e/studio.test.mjs`, which runs the real model in Chromium. User-facing notes (licences, measured times, limits) are in `docs/STUDIO.md`.
