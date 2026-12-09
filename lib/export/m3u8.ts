/**
 * Extended M3U playlists (`.m3u8`: UTF-8, no byte-order mark), both ways.
 * `toM3u8` writes `#EXTM3U`, an optional `#PLAYLIST:` title, then per entry
 * `#EXTINF:<whole seconds, or -1 when unknown>,<label>` and the path, with
 * LF line endings (Rekordbox, Serato, Traktor, VLC and Music read LF and
 * CRLF alike). A line break inside a title, label or path would split the
 * entry, so it's written as a space. `parseM3u8` reads that back, plus
 * plain M3U (paths without #EXTINF), CRLF, a byte-order mark and EXTINF
 * attributes (`#EXTINF:-1 tvg-id="x",Label`).
 *
 * No value imports and only erasable TypeScript, so Node runs it straight
 * from the source (the e2e tests import it with type stripping).
 *
 * Used by the M3U8 export (`formats.ts`) and the e2e tests; Phase 12 can
 * read history M3U with `parseM3u8`. Key exports: `toM3u8`, `parseM3u8`,
 * `M3u8Playlist`, `M3u8Entry`.
 */

export interface M3u8Entry {
  /** Duration in seconds; null when unknown (-1 in the file). */
  seconds: number | null;
  label: string;
  /** A file path or URL, as written. */
  path: string;
}

export interface M3u8Playlist {
  title?: string;
  entries: M3u8Entry[];
}

const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ");

export function toM3u8({ title, entries }: M3u8Playlist): string {
  const lines = ["#EXTM3U"];
  if (title) lines.push(`#PLAYLIST:${oneLine(title)}`);
  for (const { seconds, label, path } of entries) {
    lines.push(`#EXTINF:${seconds == null ? -1 : Math.round(seconds)},${oneLine(label)}`, oneLine(path));
  }
  return `${lines.join("\n")}\n`;
}

export function parseM3u8(text: string): M3u8Playlist {
  const playlist: M3u8Playlist = { entries: [] };
  let info: Omit<M3u8Entry, "path"> | null = null;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/).map((l) => l.trim())) {
    if (line.startsWith("#PLAYLIST:")) {
      playlist.title = line.slice("#PLAYLIST:".length).trim();
    } else if (line.startsWith("#EXTINF:")) {
      const match = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/.exec(line);
      const seconds = match ? Number(match[1]) : -1;
      info = { seconds: seconds >= 0 ? seconds : null, label: match?.[2].trim() ?? "" };
    } else if (line && !line.startsWith("#")) {
      playlist.entries.push({ seconds: info?.seconds ?? null, label: info?.label ?? "", path: line });
      info = null;
    }
  }
  return playlist;
}
