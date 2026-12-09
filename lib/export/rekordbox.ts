/**
 * A set → `rekordbox.xml` for Rekordbox's "rekordbox xml" import: every
 * track in the collection and one playlist named after the list, inside a
 * folder named after the DJ (directly under ROOT when there's no DJ name),
 * keyed by TrackID. Written by `serializeRekordboxXml`; the format rules and
 * their sources are in `lib/rekordbox/README.md`. Pure; client and server.
 *
 * TRACK attributes (unknown values are left out, not written empty):
 * - `TrackID` 1…n in list order.
 * - `Name`: the title with its mix credit ("Umoya (Extended Mix)") unless
 *   the title carries it already, since the XDJ-XZ's browser shows Name and
 *   not Mix; `Mix`: the credit as is.
 * - `Artist`, `Album`, `Genre` (the first genre), `Year`.
 * - `Location` and `Kind` from `filePathFor`: the library match's real file,
 *   else the filename pattern under the library folder.
 * - `TotalTime` in whole seconds; `AverageBpm` with two decimals ("122.00").
 * - `Tonality`: the Camelot label ("8A"). Rekordbox shows the string it gets
 *   until it analyses the file, so the DJ sees MixInKey's key.
 * - `Comments`: "MixInKey · <list name>"; `DateAdded`: `now`'s local date.
 *
 * Used by `exportList` (`formats.ts`). Key export: `rekordboxXml`.
 */
import { camelotKeyOf, fullTitle, type ExportList, type ExportSettings, type ExportTrack } from "@/lib/export/model";
import { filePathFor, kindFor, locationUri } from "@/lib/export/paths";
import { serializeRekordboxXml } from "@/lib/rekordbox/serialize";

const PRODUCT = { name: "MixInKey", version: "1.0", company: "MixInKey" };

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function attributes(track: ExportTrack, trackId: number, comments: string, settings: ExportSettings, now: Date): Record<string, string> {
  const path = filePathFor(track, settings);
  const values: Record<string, string | null | undefined> = {
    TrackID: String(trackId),
    Name: fullTitle(track),
    Artist: track.artist.trim(),
    Album: track.album.trim(),
    Genre: track.genres[0],
    Kind: kindFor(path),
    TotalTime: track.duration_ms ? String(Math.round(track.duration_ms / 1000)) : null,
    Year: /^\d{4}/.exec(track.release_date ?? "")?.[0],
    AverageBpm: track.bpm ? track.bpm.toFixed(2) : null,
    DateAdded: localDate(now),
    Comments: comments,
    Location: locationUri(path),
    Tonality: camelotKeyOf(track)?.label,
    Mix: track.mix?.trim(),
  };
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => Boolean(entry[1])));
}

export function rekordboxXml(list: ExportList, settings: ExportSettings, now: Date): string {
  const name = list.name.trim() || "MixInKey set";
  const comments = `MixInKey · ${name}`;
  const tracks = list.tracks.map((track, i) => ({ attributes: attributes(track, i + 1, comments, settings, now) }));
  const path = settings.djName.trim() ? [settings.djName.trim()] : [];
  return serializeRekordboxXml({ product: PRODUCT, tracks, playlists: [{ name, path, tracks }] });
}
