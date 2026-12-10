/**
 * Test fixture: byte builders for synthetic tagged audio files (ID3v2/v1,
 * MP4 atoms, FLAC metadata blocks, WAV/AIFF chunks), for `tags.test.ts` and
 * `scan.test.ts`. No audio, just enough container around the tags.
 */

type Part = Uint8Array | number[] | string;

/** Concatenates parts; strings are written byte per char code (so "©" is 0xA9). */
export function bytes(...parts: Part[]): Uint8Array {
  const arrays = parts.map((p) => (typeof p === "string" ? Uint8Array.from(p, (c) => c.charCodeAt(0) & 0xff) : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export const be16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
export const be24 = (n: number) => [(n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
export const be32 = (n: number) => [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
export const le32 = (n: number) => be32(n).reverse();
export const syncsafe = (n: number) => [(n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f];
export const utf8 = (s: string) => new TextEncoder().encode(s);
const utf16 = (s: string, littleEndian: boolean) =>
  bytes(Array.from({ length: s.length }, (_, i) => s.charCodeAt(i)).flatMap((u) => (littleEndian ? [u & 0xff, u >>> 8] : [u >>> 8, u & 0xff])));
export const zeros = (n: number) => new Uint8Array(n);
export const blob = (b: Uint8Array) => new Blob([b]);

// ID3

/** A text frame body: the encoding byte, then the values separated by the encoding's NUL. */
export function id3Text(encoding: 0 | 1 | 2 | 3, ...values: string[]): Uint8Array {
  const encode = (v: string) =>
    encoding === 0 ? bytes(v) : encoding === 1 ? bytes([0xff, 0xfe], utf16(v, true)) : encoding === 2 ? utf16(v, false) : utf8(v);
  const nul = encoding === 1 || encoding === 2 ? [0, 0] : [0];
  return bytes([encoding], ...values.flatMap((v, i) => (i ? [nul, encode(v)] : [encode(v)])));
}

/** A frame with its version's header: 3-char id + 24-bit size (2.2), 32-bit size (2.3), syncsafe size (2.4). */
export function id3Frame(version: 2 | 3 | 4, id: string, body: Uint8Array, flags: [number, number] = [0, 0], size = body.length): Uint8Array {
  if (version === 2) return bytes(id, be24(size), body);
  return bytes(id, version === 3 ? be32(size) : syncsafe(size), flags, body);
}

export function id3Tag(version: 2 | 3 | 4, frames: Uint8Array[], options: { flags?: number; extended?: Uint8Array; padding?: number } = {}): Uint8Array {
  const body = bytes(options.extended ?? [], ...frames, zeros(options.padding ?? 0));
  return bytes("ID3", [version, 0, options.flags ?? 0], syncsafe(body.length), body);
}

/** Unsynchronisation: a 0x00 after every 0xFF. */
export function unsynchronise(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (const x of b) {
    out.push(x);
    if (x === 0xff) out.push(0);
  }
  return Uint8Array.from(out);
}

export function id3v1(title: string, artist: string, album = ""): Uint8Array {
  const field = (s: string, n: number) => bytes(s.slice(0, n), zeros(n - Math.min(s.length, n)));
  return bytes("TAG", field(title, 30), field(artist, 30), field(album, 30), "2024", zeros(30), [0xff]);
}

/** A few MPEG frame headers' worth of fake audio. */
export const mpegAudio = (n = 1024) => bytes([0xff, 0xfb, 0x90, 0x64], zeros(n - 4));

// MP4

export const atom = (type: string, ...children: Part[]) => {
  const body = bytes(...children);
  return bytes(be32(8 + body.length), type, body);
};
export const dataAtom = (type: number, value: Part) => atom("data", be32(type), be32(0), value);
export const textItem = (type: string, value: string) => atom(type, dataAtom(1, utf8(value)));
export const freeform = (name: string, value: string) =>
  atom("----", atom("mean", zeros(4), "com.apple.iTunes"), atom("name", zeros(4), name), dataAtom(1, utf8(value)));

export function mp4(items: Uint8Array[], options: { mdat?: number; largeMdat?: boolean; quickTimeMeta?: boolean } = {}): Uint8Array {
  const audio = zeros(options.mdat ?? 4096);
  const mdat = options.largeMdat ? bytes(be32(1), "mdat", be32(0), be32(16 + audio.length), audio) : atom("mdat", audio);
  const hdlr = atom("hdlr", zeros(8), "mdirappl", zeros(9));
  const meta = options.quickTimeMeta ? atom("meta", hdlr, atom("ilst", ...items)) : atom("meta", zeros(4), hdlr, atom("ilst", ...items));
  const trak = atom("trak", atom("tkhd", zeros(84)), atom("mdia", atom("minf", atom("stbl", atom("stsz", zeros(4000))))));
  return bytes(atom("ftyp", "M4A ", zeros(4), "M4A mp42isom"), mdat, atom("moov", atom("mvhd", zeros(100)), trak, atom("udta", meta)));
}

// FLAC

const flacBlock = (type: number, last: boolean, body: Uint8Array) => bytes([(last ? 0x80 : 0) | type], be24(body.length), body);

export function vorbisComment(comments: string[]): Uint8Array {
  const vendor = utf8("reference libFLAC 1.4.3");
  return bytes(le32(vendor.length), vendor, le32(comments.length), ...comments.flatMap((c) => [le32(utf8(c).length), utf8(c)]));
}

export function flac(comments: string[], options: { picture?: number } = {}): Uint8Array {
  return bytes(
    "fLaC",
    flacBlock(0, false, zeros(34)),
    options.picture ? flacBlock(6, false, zeros(options.picture)) : [],
    flacBlock(4, true, vorbisComment(comments)),
    zeros(2048),
  );
}

// WAV / AIFF

export const chunk = (id: string, body: Part, littleEndian = true) => {
  const b = bytes(body);
  return bytes(id, littleEndian ? le32(b.length) : be32(b.length), b, b.length % 2 ? [0] : []);
};
export const infoList = (entries: Record<string, string>) =>
  chunk("LIST", bytes("INFO", ...Object.entries(entries).map(([id, value]) => chunk(id, bytes(utf8(value), [0])))));

export function wav(chunks: Uint8Array[], audio = 4096): Uint8Array {
  const body = bytes("WAVE", chunk("fmt ", zeros(16)), chunk("data", zeros(audio)), ...chunks);
  return bytes("RIFF", le32(body.length), body);
}

export function aiff(chunks: Uint8Array[], options: { audio?: number; kind?: "AIFF" | "AIFC" } = {}): Uint8Array {
  const body = bytes(options.kind ?? "AIFF", chunk("COMM", zeros(18), false), chunk("SSND", zeros(options.audio ?? 4096), false), ...chunks);
  return bytes("FORM", be32(body.length), body);
}
