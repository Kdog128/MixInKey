/**
 * Rekordbox `rekordbox.xml` (File → Export Collection in xml format) → a
 * typed library: the collection's tracks and every playlist with its tracks
 * resolved. Pure; runs in the browser (the Set Planner and gig page import it
 * client-side, nothing is uploaded), in Node and on the server.
 *
 * The format (Pioneer's "rekordbox.xml" spec):
 *
 * ```xml
 * <DJ_PLAYLISTS Version="1.0.0">
 *   <PRODUCT Name="rekordbox" Version="6.8.5" Company="AlphaTheta"/>
 *   <COLLECTION Entries="2">
 *     <TRACK TrackID="1" Name="Umoya" Artist="Amani Sol" AverageBpm="122.00"
 *            Tonality="Am" TotalTime="372" Location="file://localhost/Music/Umoya.mp3" …>
 *       <TEMPO …/><POSITION_MARK …/>
 *     </TRACK>
 *   </COLLECTION>
 *   <PLAYLISTS>
 *     <NODE Type="0" Name="ROOT" Count="1">            Type 0 = folder
 *       <NODE Type="1" Name="Friday" KeyType="0" Entries="1">   Type 1 = playlist
 *         <TRACK Key="1"/>                               KeyType 0: Key = TrackID, 1: Key = Location
 *       </NODE>
 *     </NODE>
 *   </PLAYLISTS>
 * </DJ_PLAYLISTS>
 * ```
 *
 * - `AverageBpm` "0.00" or missing → `bpm: null`. `Tonality` is kept as
 *   written ("Am", "F#m", "8A" when the DJ shows Camelot, "Abm") and parsed
 *   into a Camelot label and key name with `parseMusicalKeyString`.
 * - Playlists are listed depth-first in document order with their folder
 *   `path` (ROOT left out). Keys that match no collection track are counted
 *   in `missing`, never invented. Every TRACK's raw attributes stay in
 *   `attributes` for later readers (Phase 4's export, Phase 12's history).
 *
 * Throws `RekordboxError` for text that isn't XML or isn't a Rekordbox
 * export, with a message to show the DJ.
 *
 * Key exports: `parseRekordboxXml`, `RekordboxLibrary`, `RekordboxTrack`,
 * `RekordboxPlaylist`, `RekordboxError`, `locationPath`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import { scanXml, XmlError } from "@/lib/rekordbox/xml";

export interface RekordboxTrack {
  trackId: string;
  name: string;
  artist: string;
  album: string;
  genre: string;
  label: string;
  remixer: string;
  mix: string;
  bpm: number | null;
  /** As Rekordbox wrote it, e.g. "Am" or "8A". */
  tonality: string | null;
  /** Parsed from `tonality`, e.g. "8A" and "Am". */
  camelot: string | null;
  musicalKey: string | null;
  durationSeconds: number | null;
  /** The file URI, e.g. "file://localhost/Users/dj/Music/Umoya.mp3" (see `locationPath`). */
  location: string | null;
  year: number | null;
  playCount: number | null;
  /** Rekordbox's 0–255 star value (51 per star). */
  rating: number | null;
  dateAdded: string | null;
  /** Every attribute of the TRACK element, as written. */
  attributes: Readonly<Record<string, string>>;
}

export interface RekordboxPlaylist {
  name: string;
  /** Folder names from the top, without ROOT. */
  path: string[];
  tracks: RekordboxTrack[];
  /** Entries whose key matched no collection track. */
  missing: number;
}

export interface RekordboxLibrary {
  product: { name: string; version: string; company: string } | null;
  tracks: RekordboxTrack[];
  playlists: RekordboxPlaylist[];
}

export class RekordboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RekordboxError";
  }
}

const number = (value: string | undefined) => {
  const n = value == null || value.trim() === "" ? Number.NaN : Number(value);
  return Number.isFinite(n) ? n : null;
};
const positive = (value: string | undefined) => {
  const n = number(value);
  return n != null && n > 0 ? n : null;
};

function toTrack(a: Record<string, string>): RekordboxTrack {
  const tonality = a.Tonality?.trim() || null;
  const key = tonality ? parseMusicalKeyString(tonality) : null;
  const bpm = positive(a.AverageBpm);
  return {
    trackId: a.TrackID ?? "",
    name: a.Name?.trim() ?? "",
    artist: a.Artist?.trim() ?? "",
    album: a.Album?.trim() ?? "",
    genre: a.Genre?.trim() ?? "",
    label: a.Label?.trim() ?? "",
    remixer: a.Remixer?.trim() ?? "",
    mix: a.Mix?.trim() ?? "",
    bpm: bpm == null ? null : Math.round(bpm * 100) / 100,
    tonality,
    camelot: key?.label ?? null,
    musicalKey: key?.musicalKey ?? null,
    durationSeconds: positive(a.TotalTime),
    location: a.Location?.trim() || null,
    year: positive(a.Year),
    playCount: number(a.PlayCount),
    rating: number(a.Rating),
    dateAdded: a.DateAdded?.trim() || null,
    attributes: a,
  };
}

interface OpenNode {
  name: string;
  playlist: boolean;
  byLocation: boolean;
  keys: string[];
}

export function parseRekordboxXml(xml: string): RekordboxLibrary {
  const tracks: RekordboxTrack[] = [];
  const pending: { name: string; path: string[]; byLocation: boolean; keys: string[] }[] = [];
  const nodes: OpenNode[] = [];
  const stack: string[] = [];
  let selfClosed = false;
  let product: RekordboxLibrary["product"] = null;
  let root: string | null = null;

  try {
    scanXml(xml.replace(/^\uFEFF/, ""), {
      open(name, attributes, selfClosing) {
        root ??= name;
        const parent = stack[stack.length - 1];
        if (name === "PRODUCT" && parent === "DJ_PLAYLISTS") {
          product = { name: attributes.Name ?? "", version: attributes.Version ?? "", company: attributes.Company ?? "" };
        } else if (name === "TRACK" && parent === "COLLECTION") {
          tracks.push(toTrack(attributes));
        } else if (name === "NODE" && stack.includes("PLAYLISTS")) {
          const node = { name: attributes.Name ?? "", playlist: attributes.Type === "1", byLocation: attributes.KeyType === "1", keys: [] };
          if (selfClosing) {
            if (node.playlist) pending.push({ name: node.name, path: folderPath(), byLocation: node.byLocation, keys: [] });
          } else {
            nodes.push(node);
          }
        } else if (name === "TRACK" && parent === "NODE") {
          const node = nodes[nodes.length - 1];
          if (node?.playlist && attributes.Key != null) node.keys.push(attributes.Key);
        }
        if (!selfClosing) stack.push(name);
        selfClosed = selfClosing;
      },
      close(name) {
        // scanXml closes a self-closing tag right after opening it; it never opened a NODE here, so it mustn't close the parent one.
        if (selfClosed) {
          selfClosed = false;
          return;
        }
        if (stack[stack.length - 1] === name) stack.pop();
        if (name === "NODE" && nodes.length > 0) {
          const node = nodes.pop()!;
          if (node.playlist) pending.push({ name: node.name, path: folderPath(), byLocation: node.byLocation, keys: node.keys });
        }
      },
    });
  } catch (err) {
    if (err instanceof XmlError) throw new RekordboxError(`This file isn't valid XML: ${err.message}.`);
    throw err;
  }

  function folderPath() {
    return nodes.filter((n) => !n.playlist).map((n) => n.name).filter((name, i) => !(i === 0 && name === "ROOT"));
  }

  if (root !== "DJ_PLAYLISTS") {
    throw new RekordboxError("This isn't a Rekordbox library export. In Rekordbox use File → Export Collection in xml format, then pick that file.");
  }

  const byId = new Map(tracks.map((t) => [t.trackId, t]));
  const byLocation = new Map(tracks.flatMap((t) => (t.location ? [[t.location, t] as const] : [])));
  // Playlists hold no nodes, so they close in document order.
  const playlists = pending.map(({ name, path, byLocation: useLocation, keys }) => {
    const found = keys.map((key) => (useLocation ? byLocation.get(key) : byId.get(key)));
    return { name, path, tracks: found.filter((t): t is RekordboxTrack => t != null), missing: found.filter((t) => t == null).length };
  });
  return { product, tracks, playlists };
}

/** A Rekordbox `Location` URI as a file path: "file://localhost/Users/dj/My%20Track.mp3" → "/Users/dj/My Track.mp3" (Windows: "C:/Music/…"). */
export function locationPath(location: string): string {
  const path = location.replace(/^file:\/\/(localhost)?/i, "");
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // A stray % in the name: keep it as written.
  }
  return /^\/[A-Za-z]:\//.test(decoded) ? decoded.slice(1) : decoded;
}
