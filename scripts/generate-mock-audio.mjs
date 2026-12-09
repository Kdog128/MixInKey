#!/usr/bin/env node
/**
 * generate-mock-audio.mjs — writes the synthesized mock preview clips to disk
 * as WAV files so a human can listen to them. Mock mode itself never needs
 * this: the clips are rendered in memory at runtime by `lib/mock/audio.ts`
 * (served through the mock Deezer preview CDN and `/api/mock/audio/<clip>`).
 *
 * Usage (repo root): node scripts/generate-mock-audio.mjs [outDir]
 * Default outDir: public/mock/audio/ (gitignored — never commit the output).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MOCK_AUDIO_CLIPS, mockClipWav } from "../lib/mock/audio.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "public", "mock", "audio"));
mkdirSync(outDir, { recursive: true });

for (const [clip, info] of Object.entries(MOCK_AUDIO_CLIPS)) {
  const started = Date.now();
  const path = join(outDir, `${clip}.wav`);
  const wav = mockClipWav(clip);
  writeFileSync(path, wav);
  console.log(`${relative(process.cwd(), path)}  ${info.bpm} BPM ${info.key} (${info.camelot})  ${(wav.length / 1024).toFixed(0)} KB  ${Date.now() - started} ms`);
}
