/**
 * Prep (Phase 4) fixtures shared by `qa/e2e/prep.test.mjs` and the phase-4
 * scenes in `qa/scenes.mjs`:
 * - `PREP_SET`: six tracks from the demo gig's pool, in an order with two
 *   hard transitions (122 → 132 BPM; 131 → 123 BPM with 8A → 3A) and two
 *   low-confidence readings (#2 and #3).
 * - `linkPrepSet(page)`: saves that set for the page's visitor and links it
 *   to "Blue Light Friday", so the gig's Prep checks it.
 * - `musicFolder()`: a temporary "Music" folder holding four of the six —
 *   two found by their ID3v2.4 tags (meaningless filenames), two by
 *   "Artist - Title" filenames (no tags) — plus a track that isn't in the
 *   set and a text file. Tags and a few zero bytes only, no audio.
 *   `remove()` deletes it.
 * - `taggedMp3(frames)`: an ID3v2.4 tag (UTF-8 text frames) on zero bytes.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PREP_SET = [
  { id: "Oyj3cenZUQ6lXuoXpqcV46", artist: "Marlowe Vance", title: "Low Tide Signals" },
  { id: "5A0BVsaJN8TDsIB1wi3Bna", artist: "Saffron Hill", title: "Salt on the Window" },
  { id: "pK0vdAK1BWvzW2fx6Udbh8", artist: "Dex Carrow", title: "Southside Rewind" },
  { id: "yMF1KaFRQM0RxCGHTMkhiw", artist: "Dex Carrow, Kayla Strand", title: "Two Step Romance (feat. Kayla Strand)" },
  { id: "r6W1zC6hhOlPyAtPQ67lVS", artist: "Marlowe Vance", title: "Late Checkout" },
  { id: "lEMRJ8KbH2Hzcs3500B7rS", artist: "Saffron Hill", title: "Copper Skies" },
];

const syncsafe = (n) => [(n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f];

function frame(id, text) {
  const body = Buffer.concat([Buffer.from([3]), Buffer.from(String(text), "utf8")]);
  return Buffer.concat([Buffer.from(id, "latin1"), Buffer.from(syncsafe(body.length)), Buffer.from([0, 0]), body]);
}

/** `{ TIT2: "Title", TPE1: "Artist", TBPM: 122, TKEY: "Am" }` → an ID3v2.4-tagged file's bytes. */
export function taggedMp3(frames) {
  const body = Buffer.concat(Object.entries(frames).map(([id, text]) => frame(id, text)));
  return Buffer.concat([Buffer.from("ID3"), Buffer.from([4, 0, 0]), Buffer.from(syncsafe(body.length)), body, Buffer.alloc(2048)]);
}

export function musicFolder() {
  const root = mkdtempSync(join(tmpdir(), "mixinkey-library-"));
  const dir = join(root, "Music");
  mkdirSync(join(dir, "Beatport"), { recursive: true });
  const files = {
    "Beatport/01 track.mp3": taggedMp3({ TIT2: "Low Tide Signals", TPE1: "Marlowe Vance", TBPM: 121, TKEY: "Am" }),
    "Beatport/02 track.mp3": taggedMp3({ TIT2: "Salt on the Window (Original Mix)", TPE1: "Saffron Hill", TBPM: 122 }),
    "Dex Carrow - Southside Rewind.mp3": Buffer.alloc(4096),
    "Dex Carrow, Kayla Strand - Two Step Romance (feat. Kayla Strand).mp3": Buffer.alloc(4096),
    "Somebody Else - Not In The Set.mp3": taggedMp3({ TIT2: "Not In The Set", TPE1: "Somebody Else" }),
    "notes.txt": Buffer.from("not audio"),
  };
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
  return { dir, remove: () => rmSync(root, { recursive: true, force: true }) };
}

/** Saves `PREP_SET` and links it to the visitor's "Blue Light Friday"; the page must be on the app's origin. */
export async function linkPrepSet(page, name = "Prep test set") {
  return page.evaluate(
    async ({ tracks, name }) => {
      const call = async (path, init) => {
        const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", "x-client-id": localStorage.getItem("dj-companion-client-id") } });
        return res.json();
      };
      const { gigs } = await call("/api/gigs");
      const gig = gigs.find((g) => g.name === "Blue Light Friday");
      const saved = await call("/api/setlists", { method: "POST", body: JSON.stringify({ name, tracks: tracks.map((t, i) => ({ spotify_id: t.id, position: i + 1 })) }) });
      await call(`/api/gigs/${gig.id}`, { method: "PATCH", body: JSON.stringify({ link_set_id: saved.id }) });
      return { gig };
    },
    { tracks: PREP_SET, name }
  );
}
