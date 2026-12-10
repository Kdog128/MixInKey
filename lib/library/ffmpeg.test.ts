// Cross-check of the tag readers against files written by ffmpeg (an
// independent writer), skipped when ffmpeg isn't installed. The files are
// 0.2 s sine tones in a temp dir that is removed afterwards.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readTags } from "@/lib/library/tags";

const ffmpegAvailable = spawnSync("ffmpeg", ["-version"]).status === 0;

const TEXT = { title: "Café del Mar", artist: "Ólafur Arnalds", album: "東京" };
const meta = (fields: Record<string, string>) => Object.entries(fields).flatMap(([k, v]) => ["-metadata", `${k}=${v}`]);

describe.skipIf(!ffmpegAvailable)("readTags on files written by ffmpeg", () => {
  let dir = "";
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mixinkey-tags-"));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  async function write(name: string, args: string[]) {
    const file = path.join(dir, name);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=d=0.2", ...args, file]);
    return readTags(await fs.openAsBlob(file));
  }

  it.each(["3", "4"])("MP3, ID3v2.%s: TIT2, TPE1, TALB, TBPM, TKEY", async (version) => {
    const tags = await write(`v2${version}.mp3`, [...meta({ ...TEXT, TBPM: "124", TKEY: "Am" }), "-id3v2_version", version]);
    expect(tags).toEqual({ format: "mp3", ...TEXT, bpm: 124, key: "Am" });
  });

  it("MP3: TXXX initialkey and BPM", async () => {
    const tags = await write("txxx.mp3", meta({ title: "T", initialkey: "8A", BPM: "125.5" }));
    expect(tags).toMatchObject({ title: "T", bpm: 125.5, key: "8A" });
  });

  it("MP3: ID3v1 (ffmpeg writes it only next to ID3v2, so that is cut off)", async () => {
    await write("v1.mp3", [...meta({ title: "Night Bus", artist: "Dex Carrow", album: "Nights" }), "-write_id3v1", "1"]);
    const file = fs.readFileSync(path.join(dir, "v1.mp3"));
    const v2Size = 10 + ((file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9]);
    const tags = await readTags(new Blob([file.subarray(v2Size)]));
    expect(tags).toEqual({ format: "mp3", title: "Night Bus", artist: "Dex Carrow", album: "Nights", bpm: null, key: null });
  });

  it.each([[[]], [["-movflags", "+faststart"]]])("M4A %j: ©nam, ©ART, ©alb, tmpo", async (flags) => {
    const tags = await write(`a${flags.length}.m4a`, [...meta({ ...TEXT, tmpo: "126" }), ...flags]);
    expect(tags).toEqual({ format: "mp4", ...TEXT, bpm: 126, key: null });
  });

  it("FLAC: TITLE, ARTIST, ALBUM, BPM, INITIALKEY", async () => {
    const tags = await write("a.flac", meta({ ...TEXT, BPM: "124", INITIALKEY: "11B" }));
    expect(tags).toEqual({ format: "flac", ...TEXT, bpm: 124, key: "11B" });
  });

  it("WAV: LIST/INFO INAM, IART, IPRD", async () => {
    expect(await write("a.wav", meta(TEXT))).toEqual({ format: "wav", ...TEXT, bpm: null, key: null });
  });

  it.each(["3", "4"])("AIFF: ID3v2.%s chunk", async (version) => {
    const tags = await write(`v2${version}.aiff`, [...meta({ ...TEXT, TBPM: "128", TKEY: "F#m" }), "-write_id3v2", "1", "-id3v2_version", version]);
    expect(tags).toEqual({ format: "aiff", ...TEXT, bpm: 128, key: "F#m" });
  });

  it("AIFF: NAME, AUTH", async () => {
    const tags = await write("name.aiff", meta({ title: TEXT.title, author: TEXT.artist }));
    expect(tags).toEqual({ format: "aiff", title: TEXT.title, artist: TEXT.artist, album: null, bpm: null, key: null });
  });
});
