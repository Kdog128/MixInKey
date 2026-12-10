# Studio: mashups and re-edits in the browser

For your own DJ use, with files you own. **Everything audio runs in your browser, on files you pick.** Nothing is uploaded or stored on the server, and nothing is shared. Stems are kept in this browser only (IndexedDB, the last three tracks).

## What it does

1. **Stems:** splits a track into vocals, drums, bass and other with Meta's HTDemucs v4, the open-source Demucs model, in a background worker. It uses WebGPU when the browser has a real GPU, and multi-threaded WASM otherwise. Progress is shown, and the result is cached, so reopening the same file is instant.
2. **Mashup:** takes track A's vocal stem and track B's instrumental (B's drums + bass + other).
   - Stretches the vocal to B's tempo, counting it straight or at double or half time, whichever is closest.
   - Pitch-shifts it into B's key, or the relative key, with formant compensation so it doesn't sound chipmunked. Pitch can be overridden in semitones.
   - Lines it up on B's bar grid. Drag the vocal, or use ← → on it; nudge in 10 ms steps; pick the sections; set a loop and preview it.
3. **Re-edits:**
   - intro +16 or outro +16 (looped 8-bar phrases)
   - a 16-bar drum-only intro from the drums stem
   - radio → extended (drum intro plus a longer outro)
   - a long breakdown cut down to 8 bars
   - roll into the drop: a quantized loop roll, 1 beat on the bar two before the drop, then ½ beat on the bar before
   - an echo-out ending: the track ends after the bar before the outro, with a 2-bar echo tail on the vocal stem (or the whole mix without stems)

   Each re-edit shows as an arrangement strip with the new length. Rolls are hatched and the echo tail fades out.
4. **Ideas:** suggests where the vocal should land and which edits help, from the detected song structure.
   - With `ANTHROPIC_API_KEY` set, Claude writes the ideas. Otherwise, and always in mock mode, they're rule-based.
   - Only bars, sections, BPM and key are sent, never audio.
   - Suggestions change nothing until you press Apply.
5. **Export:** a 24-bit stereo WAV, named like `Artist - Title (MixInKey Extended Edit) [124 BPM 8A].wav`, with title, artist and comment tags. Ready for Rekordbox.

**RMX tasks:** **Open in Studio** on a Set Planner RMX moment opens this page with the task on top. The task says which of your files goes on which deck, and warns if a loaded file's BPM or key doesn't match the set. It applies its preset (radio → extended, drum-only intro, or a shorter breakdown) only when you press the button. The link carries names, BPM and key, never audio.

BPM and key come from the existing Essentia analysis of a 60-second window in the middle of the track. Click the BPM · key readout to correct them; the grid, sections and key match follow.

## Model and libraries (licences checked)

| Piece | What | Licence |
| --- | --- | --- |
| HTDemucs v4 weights | Meta's Demucs | MIT |
| ONNX export | [`timcsy/demucs-web-onnx`](https://huggingface.co/timcsy/demucs-web-onnx), pinned to revision `92e33df`, SHA-256 `e5e425c1…8077` checked before use, about 172 MB, downloaded once from Hugging Face | derived from the MIT weights; the repo states no separate licence |
| [`demucs-web`](https://github.com/timcsy/demucs-web) | STFT/iSTFT and model-I/O helpers. Its segment loop isn't used: it runs an extra segment and reports progress past 100%, so MixInKey does Demucs' own triangular overlap-add. | MIT |
| onnxruntime-web 1.31 | inference (WebGPU / WASM) | MIT |
| Signalsmith Stretch 1.3 | time-stretch and pitch-shift with formant compensation | MIT |

Ruled out: other ONNX exports under CC BY-NC (non-commercial) or OpenRAIL-M; Rubber Band (GPL); SoundTouch (LGPL, no formant control). To self-host the model, set `NEXT_PUBLIC_STEM_MODEL_URL` and `NEXT_PUBLIC_STEM_MODEL_SHA256`.

## Processing times (measured)

Measured on the build VM: headless Chromium, no GPU, so WASM on 4 threads.

| Audio | Separation |
| --- | --- |
| 7.8 s (one segment), first run (model download, session start) | 10.4 s |
| 32 s test song (6 segments) | 25–28 s |
| Two ~31 s songs, one after the other | 48–50 s |
| A 6-minute track (≈62 segments, extrapolated) | about 4½–5 minutes |

**A laptop with WebGPU will be much faster.** I couldn't measure it here (no GPU). Published reports for the same model and runtime put a 3-minute song at about a minute. A browser that only exposes a software WebGPU adapter uses WASM instead, since that's faster than emulated WebGPU. Mashup and edit renders take a second or two.

## Browser support

- **Chrome or Edge on a computer:** everything, with multi-threaded WASM (the page is cross-origin isolated) and WebGPU where available.
- **Safari and Firefox:** WebGPU and WASM are both there, but untested here.
- **Phones:** the page works, but splitting stems is heavy. Expect it to be slow, and plan on a computer for the real thing.

## Limits

- Section detection and the downbeat come from loudness per bar and stem layering. They're good on 4/4 dance music and can be fooled by long ambient intros. If bar 1 is off, move it a beat at a time with ‹ › under the waveform.
- Stem quality is Demucs' own. On the synthesized test songs the vocal stem is thinner than on real vocals, because the "singer" is a formant synth.
- The assist's daily caps (`STUDIO_ASSIST_DAILY_LIMIT`, default 20 per visitor, and `STUDIO_ASSIST_GLOBAL_DAILY_LIMIT`, default 500) are counted on the shared `recs_ai_usage` counter (migration `20261209030000_recs_research.sql`), so they hold across serverless instances. On Vercel without that table the assist answers with rule-based ideas only. Visitor ids are self-minted, so the site-wide cap is the one that bounds spend.
- No beat-matched crossfades between edit segments; joins get a 4 ms fade on the bar line.
