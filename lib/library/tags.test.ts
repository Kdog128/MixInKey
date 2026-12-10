import { describe, expect, it } from "vitest";
import { parseBpm } from "@/lib/library/bytes";
import { readTags } from "@/lib/library/tags";
import {
  aiff, atom, be16, be32, blob, bytes, chunk, dataAtom, flac, freeform, id3Frame, id3Tag, id3Text, id3v1, infoList, mp4, mpegAudio,
  le32, syncsafe, textItem, unsynchronise, utf8, wav, zeros,
} from "@/lib/library/tags.fixture";

const read = (b: Uint8Array) => readTags(blob(b));
const empty = { title: null, artist: null, album: null, bpm: null, key: null };

/** A Blob that records every range read through it. */
function countingBlob(b: Uint8Array) {
  const ranges: number[] = [];
  const inner = blob(b);
  const fake = {
    size: inner.size,
    slice(start?: number, end?: number) {
      const part = inner.slice(start, end);
      ranges.push(part.size);
      return part;
    },
  } as Blob;
  return { blob: fake, bytesRead: () => ranges.reduce((n, r) => n + r, 0), reads: () => ranges.length };
}

describe("read failures", () => {
  it("passes on a failed read after the first bytes instead of an empty result the scan would keep", async () => {
    // A FLAC with large artwork before its comments: the comments are read in a second range, which fails.
    const inner = blob(flac(["TITLE=Behind the art"], { picture: 200_000 }));
    const failing = {
      size: inner.size,
      slice(start = 0, end?: number) {
        const part = inner.slice(start, end);
        return start === 0 ? part : ({ arrayBuffer: () => Promise.reject(new DOMException("The file could not be read.", "NotReadableError")) } as Blob);
      },
    } as Blob;
    await expect(readTags(failing)).rejects.toThrow("could not be read");
    // Garbage still reads as empty.
    expect(await read(utf8("not audio at all"))).toEqual({ format: null, ...empty });
  });
});

describe("parseBpm", () => {
  it.each([
    ["124", 124], ["124.00", 124], ["124,5", 124.5], [" 128 ", 128], ["123.456", 123.46], [126, 126],
    ["0", null], ["-5", null], ["301", null], ["fast", null], ["0x7e", null], ["", null], [null, null],
  ])("%j → %j", (value, bpm) => expect(parseBpm(value)).toBe(bpm));
});

describe("ID3v2", () => {
  it.each([0, 1, 2, 3] as const)("reads v2.3 text frames in encoding %i", async (encoding) => {
    const title = encoding === 0 ? "Café del Mar" : "東京 (Extended Mix)";
    const tag = id3Tag(3, [
      id3Frame(3, "TIT2", id3Text(encoding, title)),
      id3Frame(3, "TPE1", id3Text(encoding, "Ólafur Arnalds")),
      id3Frame(3, "TALB", id3Text(encoding, "Island Songs")),
      id3Frame(3, "TBPM", id3Text(encoding, "124")),
      id3Frame(3, "TKEY", id3Text(encoding, "Am")),
    ], { padding: 256 });
    expect(await read(bytes(tag, mpegAudio()))).toEqual({ format: "mp3", title, artist: "Ólafur Arnalds", album: "Island Songs", bpm: 124, key: "Am" });
  });

  it("reads v2.4: UTF-8, NUL-separated artists, trailing NULs, TXXX key and BPM", async () => {
    const tag = id3Tag(4, [
      id3Frame(4, "TIT2", bytes(id3Text(3, "Umoya"), [0, 0])),
      id3Frame(4, "TPE1", id3Text(3, "Amani Sol", "Zola", "")),
      id3Frame(4, "TXXX", id3Text(3, "INITIALKEY", "8A")),
      id3Frame(4, "TXXX", id3Text(1, "bpm", "122.00")),
    ]);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "Umoya", artist: "Amani Sol, Zola", bpm: 122, key: "8A" });
  });

  it("prefers TKEY/TBPM over TXXX, whatever the order", async () => {
    const tag = id3Tag(3, [
      id3Frame(3, "TXXX", id3Text(0, "KEY", "Fm")),
      id3Frame(3, "TXXX", id3Text(0, "BPM", "99")),
      id3Frame(3, "TKEY", id3Text(0, "11B")),
      id3Frame(3, "TBPM", id3Text(0, "128")),
    ]);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ key: "11B", bpm: 128 });
  });

  it("reads v2.2's three-letter frames", async () => {
    const tag = id3Tag(2, [
      id3Frame(2, "TT2", id3Text(1, "Night Bus")),
      id3Frame(2, "TP1", id3Text(0, "Dex Carrow & Kayla Strand")),
      id3Frame(2, "TAL", id3Text(0, "Nights")),
      id3Frame(2, "TBP", id3Text(0, "131")),
      id3Frame(2, "TKE", id3Text(0, "F#m")),
      id3Frame(2, "TXX", id3Text(0, "initialkey", "11A")),
    ]);
    expect(await read(bytes(tag, mpegAudio()))).toEqual({ format: "mp3", title: "Night Bus", artist: "Dex Carrow & Kayla Strand", album: "Nights", bpm: 131, key: "F#m" });
  });

  it("skips a v2.3 extended header and undoes whole-tag unsynchronisation", async () => {
    const frames = bytes(
      id3Frame(3, "TIT2", id3Text(0, "ÿàÿÿ Title")), // 0xFF 0xE0: needs unsynchronisation
      id3Frame(3, "TPE1", id3Text(1, "Ünsync")),
    );
    const body = unsynchronise(bytes(be32(6), zeros(6), frames));
    const tag = bytes("ID3", [3, 0, 0x80 | 0x40], syncsafe(body.length), body);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "ÿàÿÿ Title", artist: "Ünsync" });
  });

  it("handles v2.4 per-frame unsynchronisation, data length indicators, group ids and an extended header", async () => {
    const raw = id3Text(1, "ÿÿ Ölmix");
    const unsynced = unsynchronise(raw);
    const tag = id3Tag(4, [
      id3Frame(4, "TIT2", bytes(syncsafe(raw.length), unsynced), [0, 0x02 | 0x01]),
      id3Frame(4, "TPE1", bytes([7], id3Text(3, "Grouped")), [0, 0x40]),
    ], { flags: 0x40, extended: bytes(syncsafe(6), [1, 0]) });
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "ÿÿ Ölmix", artist: "Grouped" });
  });

  it("tolerates an iTunes plain v2.4 size whose syncsafe reading lands on a zero inside the frame", async () => {
    // Plain 256 reads as syncsafe 128, and byte 128 of this text frame is its NUL padding.
    const title = bytes(id3Text(0, "Padded Title"), zeros(256 - id3Text(0, "Padded Title").length));
    const tag = id3Tag(4, [bytes("TIT2", be32(256), [0, 0], title), id3Frame(4, "TPE1", id3Text(3, "Next Frame"))]);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "Padded Title", artist: "Next Frame" });
  });

  it("tolerates iTunes' plain (non-syncsafe) v2.4 frame sizes", async () => {
    const comment = id3Text(3, "x".repeat(300));
    const tag = id3Tag(4, [
      bytes("COMM", be32(comment.length), [0, 0], comment), // 300 → 0x0000012D: a syncsafe read gives 173
      id3Frame(4, "TIT2", id3Text(3, "After iTunes")),
      bytes("TPE1", be32(0x81), [0, 0], id3Text(3, "A".repeat(0x80))), // a high bit set: can't be syncsafe
      id3Frame(4, "TALB", id3Text(3, "Album")),
    ]);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "After iTunes", artist: "A".repeat(0x80), album: "Album" });
  });

  it("skips compressed and encrypted frames", async () => {
    const tag = id3Tag(3, [
      id3Frame(3, "TIT2", id3Text(0, "zlib junk"), [0, 0x80]),
      id3Frame(3, "TPE1", id3Text(0, "encrypted"), [0, 0x40]),
      id3Frame(3, "TIT2", id3Text(0, "Plain")),
    ]);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "Plain", artist: null });
  });

  it("falls back to ID3v1 for a missing title or artist, and reads an ID3v1-only MP3", async () => {
    const v2 = id3Tag(3, [id3Frame(3, "TIT2", id3Text(0, "From v2"))]);
    expect(await read(bytes(v2, mpegAudio(), id3v1("From v1", "V1 Artist", "V1 Album")))).toMatchObject({ title: "From v2", artist: "V1 Artist", album: "V1 Album" });
    expect(await read(bytes(mpegAudio(), id3v1("Café", "Ólafur")))).toEqual({ ...empty, format: "mp3", title: "Café", artist: "Ólafur" });
    expect(await read(bytes(mpegAudio(), id3v1("", "")))).toEqual({ ...empty, format: "mp3" });
    expect(await read(bytes(mpegAudio(), "TAG", utf8("Café"), zeros(120)))).toMatchObject({ title: "Café" }); // UTF-8 in ID3v1
  });

  it("reads only the tag's text frames: cover art and audio are skipped", async () => {
    const tag = id3Tag(3, [
      id3Frame(3, "APIC", zeros(1_000_000)),
      id3Frame(3, "TIT2", id3Text(0, "Behind the art")),
      id3Frame(3, "TPE1", id3Text(0, "Artist")),
    ]);
    const file = countingBlob(bytes(tag, mpegAudio(4_000_000)));
    expect(await readTags(file.blob)).toMatchObject({ title: "Behind the art", artist: "Artist" });
    expect(file.bytesRead()).toBeLessThan(200_000);
  });
});

describe("MP4", () => {
  const items = [
    textItem("©nam", "Umoya (Extended Mix)"),
    textItem("©ART", "Amani Sol & Zola"),
    textItem("©alb", "東京"),
    atom("covr", dataAtom(13, zeros(300_000))),
    atom("tmpo", dataAtom(21, be16(122))),
    freeform("initialkey", "8A"),
  ];

  it("reads ilst items with moov after a big mdat, without reading mdat or covr", async () => {
    const file = countingBlob(mp4(items, { mdat: 3_000_000 }));
    expect(await readTags(file.blob)).toEqual({ format: "mp4", title: "Umoya (Extended Mix)", artist: "Amani Sol & Zola", album: "東京", bpm: 122, key: "8A" });
    expect(file.bytesRead()).toBeLessThan(200_000);
  });

  it("handles 64-bit atom sizes and QuickTime-style meta", async () => {
    expect(await read(mp4(items, { largeMdat: true, quickTimeMeta: true }))).toMatchObject({ title: "Umoya (Extended Mix)", bpm: 122, key: "8A" });
  });

  it("uses freeform KEY/BPM when tmpo is missing, case-insensitively", async () => {
    const tags = await read(mp4([textItem("©nam", "Free"), freeform("KEY", "Abm"), freeform("bpm", "126,5")]));
    expect(tags).toMatchObject({ title: "Free", key: "Abm", bpm: 126.5 });
  });
});

describe("FLAC", () => {
  it("reads VORBIS_COMMENT after STREAMINFO and PICTURE, names case-insensitive", async () => {
    const tags = await read(flac(["title=Café del Mar", "ARTIST=Energy 52", "Artist=Ólafur", "ALBUM=Ibiza", "BPM=124.00", "INITIALKEY=11B", "KEY=Am"], { picture: 200_000 }));
    expect(tags).toEqual({ format: "flac", title: "Café del Mar", artist: "Energy 52, Ólafur", album: "Ibiza", bpm: 124, key: "11B" });
  });

  it("falls back to TEMPO and KEY", async () => {
    expect(await read(flac(["TITLE=x", "TEMPO=121", "KEY=F#m"]))).toMatchObject({ bpm: 121, key: "F#m" });
  });

  it("reads a FLAC behind an ID3v2 tag, Vorbis comments winning", async () => {
    const tag = id3Tag(3, [id3Frame(3, "TIT2", id3Text(0, "ID3 title")), id3Frame(3, "TKEY", id3Text(0, "Am"))]);
    expect(await read(bytes(tag, flac(["TITLE=Vorbis title"])))).toMatchObject({ format: "flac", title: "Vorbis title", key: "Am" });
  });
});

describe("WAV", () => {
  it("reads LIST/INFO (UTF-8, odd sizes padded)", async () => {
    const tags = await read(wav([infoList({ INAM: "Café", IART: "Ólafur Arnalds", IPRD: "Odd" })]));
    expect(tags).toEqual({ ...empty, format: "wav", title: "Café", artist: "Ólafur Arnalds", album: "Odd" });
  });

  it("reads Latin-1 INFO text", async () => {
    expect(await read(wav([chunk("LIST", bytes("INFO", chunk("INAM", bytes("Caf\xe9", [0]))))]))).toMatchObject({ title: "Café" });
  });

  it.each(["id3 ", "ID3 "])("prefers an %j chunk, INFO filling in", async (id) => {
    const tag = id3Tag(3, [id3Frame(3, "TIT2", id3Text(1, "東京")), id3Frame(3, "TBPM", id3Text(0, "128")), id3Frame(3, "TKEY", id3Text(0, "8A"))]);
    const tags = await read(wav([infoList({ INAM: "Info title", IART: "Info artist" }), chunk(id, tag)], 3_000_001));
    expect(tags).toEqual({ format: "wav", title: "東京", artist: "Info artist", album: null, bpm: 128, key: "8A" });
  });
});

describe("AIFF", () => {
  it("reads an ID3 chunk, NAME/AUTH filling in", async () => {
    const tag = id3Tag(4, [id3Frame(4, "TPE1", id3Text(3, "Ólafur")), id3Frame(4, "TKEY", id3Text(3, "A minor"))]);
    const tags = await read(aiff([chunk("NAME", "Name title", false), chunk("AUTH", "Auth artist", false), chunk("ID3 ", tag, false)]));
    expect(tags).toEqual({ ...empty, format: "aiff", title: "Name title", artist: "Ólafur", key: "A minor" });
  });

  it("reads AIFC with NAME/AUTH only", async () => {
    expect(await read(aiff([chunk("NAME", utf8("Café"), false), chunk("AUTH", "Me", false)], { kind: "AIFC" }))).toMatchObject({ format: "aiff", title: "Café", artist: "Me" });
  });
});

describe("garbage and truncated input", () => {
  const valid = {
    mp3: bytes(id3Tag(3, [id3Frame(3, "TIT2", id3Text(0, "T")), id3Frame(3, "TPE1", id3Text(0, "A"))]), mpegAudio()),
    mp4: mp4([textItem("©nam", "T")]),
    flac: flac(["TITLE=T"]),
    wav: wav([infoList({ INAM: "T" })]),
    aiff: aiff([chunk("NAME", "T", false)]),
  };

  it("returns an empty result for unknown or garbage data", async () => {
    const random = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919 + 13) % 251);
    for (const b of [new Uint8Array(0), bytes("ID"), utf8("hello world, not audio"), random, bytes("OggS", zeros(100))]) {
      expect(await read(b)).toEqual({ format: null, ...empty });
    }
  });

  it("never throws on any truncation of a valid file", async () => {
    for (const [format, file] of Object.entries(valid)) {
      for (let n = 0; n <= file.length; n += Math.max(1, Math.floor(file.length / 97))) {
        const tags = await read(file.subarray(0, n));
        expect([null, format]).toContain(tags.format);
      }
    }
  });

  it("survives absurd sizes", async () => {
    const hugeTag = bytes("ID3", [3, 0, 0], [0x7f, 0x7f, 0x7f, 0x7f], id3Frame(3, "TIT2", id3Text(0, "Cut")));
    expect(await read(hugeTag)).toMatchObject({ format: "mp3", title: "Cut" });
    const hugeFrame = bytes("ID3", [4, 0, 0], syncsafe(20), "TIT2", [0x7f, 0x7f, 0x7f, 0x7f], [0, 0], zeros(10));
    expect(await read(hugeFrame)).toMatchObject({ format: "mp3", title: null });
    const loopingAtom = bytes(atom("ftyp", "M4A "), be32(0), "moov", zeros(8));
    expect(await read(loopingAtom)).toMatchObject({ format: "mp4", title: null });
    expect(await read(bytes("fLaC", [0x04, 0xff, 0xff, 0xff], zeros(10)))).toMatchObject({ format: "flac", title: null });
    expect(await read(bytes("RIFF", le32(0xffffffff), "WAVE", "LIST", le32(0xfffffff0), "INFO"))).toMatchObject({ format: "wav", title: null });
  });

  it("rejects only when the blob can't be read", async () => {
    const gone = { size: 100, slice: () => ({ arrayBuffer: () => Promise.reject(new Error("NotReadableError")) }) } as unknown as Blob;
    await expect(readTags(gone)).rejects.toThrow("NotReadableError");
  });
});

describe("large tags", () => {
  it("reads the text frames after cover art larger than 1 MiB in a whole-tag-unsynchronised v2.3 tag", async () => {
    // Cover art full of 0xFF bytes, so unsynchronisation adds a 0x00 after each.
    const art = new Uint8Array(1_200_000).fill(0xff);
    const frames = bytes(id3Frame(3, "APIC", art), id3Frame(3, "TIT2", id3Text(0, "After the art")), id3Frame(3, "TPE1", id3Text(3, "Late Frames")), id3Frame(3, "TBPM", id3Text(0, "126")));
    const body = unsynchronise(frames);
    const tag = bytes("ID3", [3, 0, 0x80], syncsafe(body.length), body);
    expect(await read(bytes(tag, mpegAudio()))).toMatchObject({ title: "After the art", artist: "Late Frames", bpm: 126 });
  });

  it("reads a FLAC comment block of many repeated names in linear time", async () => {
    // About 40,000 repeats of one name (under the 1 MiB block cap): copying the list per comment took seconds.
    const comments = ["TITLE=Repeats", "ARTIST=One", "ARTIST=Two", ...Array.from({ length: 40_000 }, (_, i) => `PERFORMER=${i}`)];
    const started = performance.now();
    expect(await read(flac(comments))).toMatchObject({ title: "Repeats", artist: "One, Two" });
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
