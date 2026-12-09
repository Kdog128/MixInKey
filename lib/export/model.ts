/**
 * The export model: a set's tracks with their order and library state, the
 * DJ's export settings, the formats and the file each one produces, plus the
 * track fields every format shares (the mix credit, the full title, the
 * Camelot key). Pure; client and server.
 *
 * Used by every module in `lib/export/` and by the export dialog. Key
 * exports: `ExportTrack`, `ExportList`, `ExportSettings`, `ExportFormat`,
 * `ExportFile`, `mixCredit`, `fullTitle`, `camelotKeyOf`, `formatNumber`.
 */
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import type { Track } from "@/lib/track";

export interface ExportTrack extends Track {
  /** 1-based position in the list. */
  position: number;
  /** From the library match; null when the library wasn't scanned. */
  owned: boolean | null;
  /** The real file's path relative to the scanned library folder ("/" separators), when the library match found it. */
  libraryPath: string | null;
}

export interface ExportList {
  /** The gig or set name. */
  name: string;
  tracks: ExportTrack[];
}

export interface ExportSettings {
  /** The DJ's music folder as Rekordbox sees it: "/Users/dj/Music" or "C:\Users\dj\Music". */
  libraryPath: string;
  /** File name for tracks the library match didn't find, with Krate's tokens `{artist} {title} {mix} {bpm} {key}`. */
  filenamePattern: string;
  /** The Rekordbox folder the playlist goes in, and the buy list's header; "" for none. */
  djName: string;
}

export type ExportFormat = "rekordbox" | "m3u8" | "csv" | "buylist-html" | "buylist-csv";

export interface ExportFile {
  format: ExportFormat;
  filename: string;
  mime: string;
  text: string;
}

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

/** The version credit, or "" when there's none or the title already carries it ("Umoya (Extended Mix)", "Hold the Light - Extended Mix"). */
export function mixCredit({ title, mix }: Pick<Track, "title" | "mix">): string {
  const credit = squash(mix ?? "");
  const [t, m] = [squash(title).toLowerCase(), credit.toLowerCase()];
  return !credit || t.includes(`(${m})`) || t.includes(`[${m}]`) || t.endsWith(` - ${m}`) ? "" : credit;
}

/** The title with its mix credit: "Umoya (Extended Mix)". */
export function fullTitle(track: Pick<Track, "title" | "mix">): string {
  const credit = mixCredit(track);
  return credit ? `${track.title.trim()} (${credit})` : track.title.trim();
}

/** The key on the Camelot wheel, from the Camelot label or else the musical key. */
export function camelotKeyOf(track: Pick<Track, "camelot" | "musical_key">): CamelotKey | null {
  return parseMusicalKeyString(track.camelot ?? "") ?? parseMusicalKeyString(track.musical_key ?? "");
}

/** A BPM or 0–1 value for people: at most two decimals, a dot, no trailing zeros ("122", "121.5", "0.62"); "" when unknown. */
export const formatNumber = (n: number | null) => (n == null ? "" : String(Math.round(n * 100) / 100));
