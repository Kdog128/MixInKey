/**
 * The inverse of `parseRekordboxXml`: a library (product, collection tracks
 * as raw attributes, playlists under folder paths) → `rekordbox.xml` text in
 * AlphaTheta's "XML file format for playlists sharing" (format rules and
 * sources in `README.md`). Pure; client and server.
 *
 * A parsed `RekordboxLibrary` fits the input as is, so parse → serialize
 * keeps every TRACK attribute, unknown ones included. TRACK attributes are
 * written in the spec's order (`ATTRIBUTE_ORDER`), then any others in their
 * own order. Folders are rebuilt from the playlists' paths (same-named
 * sibling folders merge; a folder with no playlist inside isn't written).
 * Playlists are keyed by TrackID (`KeyType="0"`), so every playlist track
 * needs a `TrackID` that's in the collection. Not written: TEMPO and
 * POSITION_MARK (the parser doesn't keep beat grids or cues) and keys the
 * parser couldn't resolve (`missing`).
 *
 * Used by Phase 4's set export (`lib/export/rekordbox.ts`); Phase 12 can
 * reuse it. Key exports: `serializeRekordboxXml`, `RekordboxXmlInput`,
 * `ATTRIBUTE_ORDER`.
 */
import { escapeXml } from "@/lib/rekordbox/xml";

interface XmlTrack {
  attributes: Readonly<Record<string, string>>;
}

export interface RekordboxXmlInput {
  product: { name: string; version: string; company: string } | null;
  /** COLLECTION entries, each with a unique `TrackID` and (Rekordbox needs it) a `Location`. */
  tracks: readonly XmlTrack[];
  /** `path`: folder names from the top, without ROOT. */
  playlists: readonly { name: string; path: readonly string[]; tracks: readonly XmlTrack[] }[];
}

/** TRACK attributes in the order of Rekordbox's spec (and its own exports). */
export const ATTRIBUTE_ORDER = [
  "TrackID", "Name", "Artist", "Composer", "Album", "Grouping", "Genre", "Kind", "Size", "TotalTime", "DiscNumber",
  "TrackNumber", "Year", "AverageBpm", "DateModified", "DateAdded", "BitRate", "SampleRate", "Comments", "PlayCount",
  "LastPlayed", "Rating", "Location", "Remixer", "Tonality", "Label", "Mix", "Colour",
] as const;

const RANK = new Map<string, number>(ATTRIBUTE_ORDER.map((name, i) => [name, i]));
const rank = (name: string) => RANK.get(name) ?? ATTRIBUTE_ORDER.length;

type Playlist = RekordboxXmlInput["playlists"][number];
interface Folder {
  name: string;
  children: (Folder | Playlist)[];
}

function element(depth: number, name: string, attributes: [string, string][], children: string[] = []): string[] {
  const indent = "  ".repeat(depth);
  const open = `${indent}<${name}${attributes.map(([key, value]) => ` ${key}="${escapeXml(value)}"`).join("")}`;
  return children.length > 0 ? [`${open}>`, ...children, `${indent}</${name}>`] : [`${open}/>`];
}

function folderTree(playlists: readonly Playlist[]): Folder {
  const root: Folder = { name: "ROOT", children: [] };
  for (const playlist of playlists) {
    let folder = root;
    for (const name of playlist.path) {
      let next = folder.children.find((c): c is Folder => !("tracks" in c) && c.name === name);
      if (!next) folder.children.push((next = { name, children: [] }));
      folder = next;
    }
    folder.children.push(playlist);
  }
  return root;
}

function node(item: Folder | Playlist, depth: number): string[] {
  if ("tracks" in item) {
    const keys = item.tracks.map((t) => element(depth + 1, "TRACK", [["Key", t.attributes.TrackID ?? ""]])[0]);
    return element(depth, "NODE", [["Type", "1"], ["Name", item.name], ["KeyType", "0"], ["Entries", String(item.tracks.length)]], keys);
  }
  const children = item.children.flatMap((child) => node(child, depth + 1));
  return element(depth, "NODE", [["Type", "0"], ["Name", item.name], ["Count", String(item.children.length)]], children);
}

export function serializeRekordboxXml({ product, tracks, playlists }: RekordboxXmlInput): string {
  const collection = tracks.flatMap((t) => element(2, "TRACK", Object.entries(t.attributes).sort(([a], [b]) => rank(a) - rank(b))));
  const body = [
    ...(product ? element(1, "PRODUCT", [["Name", product.name], ["Version", product.version], ["Company", product.company]]) : []),
    ...element(1, "COLLECTION", [["Entries", String(tracks.length)]], collection),
    ...element(1, "PLAYLISTS", [], node(folderTree(playlists), 2)),
  ];
  return ['<?xml version="1.0" encoding="UTF-8"?>', ...element(0, "DJ_PLAYLISTS", [["Version", "1.0.0"]], body), ""].join("\n");
}
