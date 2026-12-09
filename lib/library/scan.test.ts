import { describe, expect, it } from "vitest";
import { libraryFile, scanDirectory, scanFiles, type DirectoryHandle, type LibraryFile } from "@/lib/library/scan";
import { atom, be16, bytes, dataAtom, flac, id3Frame, id3Tag, id3Text, mp4, mpegAudio, textItem } from "@/lib/library/tags.fixture";

interface Tree {
  [name: string]: Tree | File;
}

/** A fake `FileSystemDirectoryHandle` over a tree of `File`s. */
function directory(name: string, tree: Tree, getFile?: (file: File) => Promise<File>): DirectoryHandle {
  return {
    kind: "directory",
    name,
    async *values() {
      for (const [entry, value] of Object.entries(tree)) {
        if (value instanceof File) yield { kind: "file" as const, name: entry, getFile: () => (getFile ? getFile(value) : Promise.resolve(value)) };
        else yield directory(entry, value, getFile);
      }
    },
  };
}

const mp3 = (name: string, title: string, artist: string, extra: Uint8Array[] = [], lastModified = 1_700_000_000_000) =>
  new File([bytes(id3Tag(4, [id3Frame(4, "TIT2", id3Text(3, title)), id3Frame(4, "TPE1", id3Text(3, artist)), ...extra]), mpegAudio())], name, { lastModified });

const library = (): Tree => ({
  "Afro House": {
    "Amani Sol - Umoya.mp3": mp3("Amani Sol - Umoya.mp3", "Umoya (Extended Mix)", "Amani Sol", [id3Frame(4, "TBPM", id3Text(3, "122")), id3Frame(4, "TKEY", id3Text(3, "Am"))]),
    "Night Bus.flac": new File([flac(["TITLE=Night Bus", "ARTIST=Dex Carrow", "INITIALKEY=8A"])], "Night Bus.flac"),
    "cover.jpg": new File([bytes("not audio")], "cover.jpg"),
    "._Amani Sol - Umoya.mp3": new File([bytes("AppleDouble")], "._Amani Sol - Umoya.mp3"),
  },
  "01 - Shy Margate - Overtime (Dub).mp3": new File([mpegAudio()], "01 - Shy Margate - Overtime (Dub).mp3"),
  "Café del Mar - Ólafur.ogg": new File([bytes("OggS")], "Café del Mar - Ólafur.ogg"),
  "東京.m4a": new File([mp4([textItem("©nam", "東京"), textItem("©ART", "坂本龍一"), atom("tmpo", dataAtom(21, be16(98)))])], "東京.m4a"),
  ".DS_Store": new File([bytes("junk")], ".DS_Store"),
  ".Trashes": { "Deleted - Track.mp3": mp3("Deleted - Track.mp3", "Deleted", "Gone") },
});

describe("libraryFile", () => {
  const meta = { size: 10, lastModified: 5 };
  const tags = { format: "mp3" as const, title: null, artist: null, album: null, bpm: null, key: null };

  it("lets tags win, splitting the title's version credit into mix", () => {
    const entry = libraryFile("x/Wrong - Name.mp3", meta, { ...tags, title: "Umoya (Black Coffee Remix)", artist: "Amani Sol", album: "Umoya EP", bpm: 122, key: "Am" });
    expect(entry).toEqual({
      path: "x/Wrong - Name.mp3", size: 10, lastModified: 5, title: "Umoya", artist: "Amani Sol", mix: "Black Coffee Remix",
      album: "Umoya EP", bpm: 122, key: "Am", camelot: "8A", source: "tags",
    });
  });

  it("fills a missing title, artist or mix from the filename", () => {
    expect(libraryFile("Amani Sol - Umoya (Extended Mix).mp3", meta, { ...tags, title: "Umoya", key: "11B" })).toMatchObject({ title: "Umoya", artist: "Amani Sol", mix: "Extended Mix", camelot: "11B", source: "tags" });
    expect(libraryFile("Amani Sol - Umoya (Extended Mix).mp3", meta, { ...tags, artist: "Tagged Artist" })).toMatchObject({ title: "Umoya", artist: "Tagged Artist", mix: "Extended Mix", source: "filename" });
    expect(libraryFile("Umoya.ogg", meta, null)).toMatchObject({ title: "Umoya", artist: "", mix: null, bpm: null, key: null, camelot: null, source: "filename" });
    expect(libraryFile("Umoya.mp3", meta, { ...tags, title: "Umoya", key: "not a key" })).toMatchObject({ key: "not a key", camelot: null });
  });
});

describe("scanDirectory", () => {
  it("walks the folder, skips hidden and non-audio files, reads tags with the filename as fallback", async () => {
    const progress: string[] = [];
    const scan = await scanDirectory(directory("Music", library()), { onProgress: (p) => progress.push(`${p.done}/${p.total}`) });
    expect(scan.folder).toBe("Music");
    expect(Date.parse(scan.scannedAt)).not.toBeNaN();
    expect(scan.files.map((f) => [f.path, f.title, f.artist, f.mix, f.bpm, f.camelot, f.source])).toEqual([
      ["01 - Shy Margate - Overtime (Dub).mp3", "Overtime", "Shy Margate", "Dub", null, null, "filename"],
      ["Afro House/Amani Sol - Umoya.mp3", "Umoya", "Amani Sol", "Extended Mix", 122, "8A", "tags"],
      ["Afro House/Night Bus.flac", "Night Bus", "Dex Carrow", null, null, "8A", "tags"],
      ["Café del Mar - Ólafur.ogg", "Ólafur", "Café del Mar", null, null, null, "filename"],
      ["東京.m4a", "東京", "坂本龍一", null, 98, null, "tags"],
    ]);
    expect(scan.stats).toMatchObject({ total: 5, reused: 0, tagged: 3, filenameOnly: 2, failed: 0 });
    expect(progress).toEqual(["1/5", "2/5", "3/5", "4/5", "5/5"]);
  });

  it("reuses unchanged files from the previous scan without reading them", async () => {
    const tree = library();
    const first = await scanDirectory(directory("Music", tree));
    const afro = tree["Afro House"] as Tree;
    afro["Amani Sol - Umoya.mp3"] = mp3("Amani Sol - Umoya.mp3", "Umoya (Radio Edit)", "Amani Sol", [], 1_800_000_000_000);
    afro["New - Track.mp3"] = mp3("New - Track.mp3", "New Track", "Newcomer");
    delete tree["東京.m4a"];
    const read: string[] = [];
    const watched = directory("Music", tree, async (file) => {
      const slice = (start?: number, end?: number) => {
        read.push(file.name);
        return file.slice(start, end);
      };
      return { name: file.name, size: file.size, lastModified: file.lastModified, slice } as File;
    });
    const second = await scanDirectory(watched, { previous: first.files });
    expect([...new Set(read)].sort()).toEqual(["Amani Sol - Umoya.mp3", "New - Track.mp3"]);
    expect(second.stats).toMatchObject({ total: 5, reused: 3, tagged: 2, filenameOnly: 0, failed: 0 });
    expect(second.files.find((f) => f.path.endsWith("Umoya.mp3"))?.mix).toBe("Radio Edit");
    expect(second.files.find((f) => f.path === "Afro House/Night Bus.flac")).toBe(first.files.find((f) => f.path === "Afro House/Night Bus.flac"));
    expect(second.files.some((f) => f.path === "東京.m4a")).toBe(false);
  });

  it("counts files that can't be opened or read as failed and leaves them out", async () => {
    const unreadable = Object.assign(new File([mpegAudio()], "Bad - Read.mp3"), { slice: () => ({ arrayBuffer: () => Promise.reject(new Error("NotReadableError")) }) });
    const tree: Tree = { "Gone - Away.mp3": new File([mpegAudio()], "Gone - Away.mp3"), "Bad - Read.mp3": unreadable, "Fine - Track.mp3": mp3("Fine - Track.mp3", "Fine", "Track") };
    const scan = await scanDirectory(directory("Music", tree, async (file) => (file.name === "Gone - Away.mp3" ? Promise.reject(new Error("NotFoundError")) : file)));
    expect(scan.files.map((f) => f.path)).toEqual(["Fine - Track.mp3"]);
    expect(scan.stats).toMatchObject({ total: 3, tagged: 1, failed: 2 });
  });

  it("rejects with the signal's reason when aborted", async () => {
    const controller = new AbortController();
    const tree: Tree = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`A - T${i}.mp3`, mp3(`A - T${i}.mp3`, `T${i}`, "A")]));
    let seen = 0;
    const onProgress = ({ done }: { done: number }) => {
      seen = done;
      if (done === 3) controller.abort();
    };
    const scanning = scanDirectory(directory("Music", tree), { concurrency: 2, signal: controller.signal, onProgress });
    await expect(scanning).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toBeLessThan(10);
    await expect(scanDirectory(directory("Music", tree), { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps at most `concurrency` files open at once", async () => {
    let open = 0;
    let peak = 0;
    const tree: Tree = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`A - T${i}.mp3`, mp3(`A - T${i}.mp3`, `T${i}`, "A")]));
    await scanDirectory(directory("Music", tree, async (file) => {
      peak = Math.max(peak, ++open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open--;
      return file;
    }), { concurrency: 3 });
    expect(peak).toBe(3);
  });

  it("scans 2 000 generated files quickly", async () => {
    const tree: Tree = {};
    for (let d = 0; d < 20; d++) {
      const folder: Tree = (tree[`Genre ${d}`] = {});
      for (let i = 0; i < 100; i++) folder[`Artist ${i} - Track ${d}-${i}.mp3`] = mp3(`x.mp3`, `Track ${d}-${i} (Extended Mix)`, `Artist ${i}`, [id3Frame(4, "TBPM", id3Text(3, "124")), id3Frame(4, "APIC", new Uint8Array(30_000))]);
    }
    const scan = await scanDirectory(directory("Music", tree));
    const again = await scanDirectory(directory("Music", tree), { previous: scan.files });
    console.log(`scanDirectory: ${scan.stats.total} generated files (ID3v2.4 + 30 KB cover each) in ${scan.stats.ms} ms; rescan with reuse in ${again.stats.ms} ms`);
    expect(scan.stats).toMatchObject({ total: 2000, tagged: 2000 });
    expect(again.stats.reused).toBe(2000);
    expect(scan.stats.ms).toBeLessThan(5000);
  });
});

describe("scanFiles", () => {
  const picked = (relative: string, file: File) => Object.defineProperty(file, "webkitRelativePath", { value: relative });

  it("takes paths from webkitRelativePath minus the top folder, which names the folder", async () => {
    const files = [
      picked("Music/Afro House/Amani Sol - Umoya.mp3", mp3("Amani Sol - Umoya.mp3", "Umoya", "Amani Sol")),
      picked("Music/.hidden/Secret - Track.mp3", mp3("Secret - Track.mp3", "Secret", "Track")),
      picked("Music/notes.txt", new File([bytes("hi")], "notes.txt")),
      picked("Music/Shy Margate - Overtime.wav", new File([bytes("RIFF")], "Shy Margate - Overtime.wav")),
    ];
    const scan = await scanFiles(files);
    expect(scan.folder).toBe("Music");
    expect(scan.files.map((f: LibraryFile) => [f.path, f.title, f.source])).toEqual([
      ["Afro House/Amani Sol - Umoya.mp3", "Umoya", "tags"],
      ["Shy Margate - Overtime.wav", "Overtime", "filename"],
    ]);
  });

  it("accepts loose files without a relative path", async () => {
    const scan = await scanFiles([new File([mpegAudio()], "Amani Sol - Umoya.mp3")]);
    expect(scan).toMatchObject({ folder: "", files: [{ path: "Amani Sol - Umoya.mp3", artist: "Amani Sol", title: "Umoya" }] });
  });
});
