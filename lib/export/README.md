# `lib/export/` — set exports (Phase 4, Prep)

Turns a set (a gig's linked set or pool, in order, with the library match's result per track) into files: Rekordbox XML, an M3U8 playlist, a CSV with every field, and a Beatport buy list as HTML or CSV. Pure TypeScript with no DOM, so it runs in the browser (the export dialog builds the file and downloads it), in Node and on the server. DJ KYN's path: Spotify → Soundiiz → Beatport (buy) → Rekordbox (analyse) → USB → Pioneer XDJ-XZ.

Who uses it: the Prep export dialog (`components/prep/`), which stores `ExportSettings` and passes `owned`/`libraryPath` from the library match; the e2e tests (`csv.ts` and `m3u8.ts` import straight into Node); Phase 15's Beatport cart can build on `toBuy` and `beatportSearchUrl`; Phase 12 can read M3U history with `parseM3u8`.

| File | What | Key exports |
| --- | --- | --- |
| `model.ts` | The input and output types, and the track fields every format shares. | `ExportTrack`, `ExportList`, `ExportSettings`, `ExportFormat`, `ExportFile`, `mixCredit`, `fullTitle`, `camelotKeyOf`, `formatNumber` |
| `settings.ts` | Zod schema, neutral defaults and a per-field-fallback reader for the DJ's settings (Krate §9). | `exportSettingsSchema`, `DEFAULT_EXPORT_SETTINGS`, `readExportSettings` |
| `paths.ts` | File name from the pattern, absolute path, Rekordbox `Location` URI and `Kind`. | `fileNameFor`, `filePathFor`, `locationUri`, `kindFor` |
| `formats.ts` | The entry point: any format → `{ format, filename, mime, text }`; the set CSV columns and the M3U8 mapping. | `exportList` |
| `rekordbox.ts` | Set → `rekordbox.xml` through `lib/rekordbox/serialize.ts`. | `rekordboxXml` |
| `buy-list.ts` | Tracks to buy, Beatport search links, the HTML page and CSV rows. | `toBuy`, `beatportSearchUrl`, `buyListHtml`, `buyListRows` |
| `csv.ts` | RFC 4180 writer and parser with a formula-injection guard. No value imports (Node-importable). | `toCsv`, `parseCsv` |
| `m3u8.ts` | Extended M3U writer and parser. No value imports (Node-importable). | `toM3u8`, `parseM3u8`, `M3u8Playlist`, `M3u8Entry` |

```ts
const file = exportList("rekordbox", { name: gig.name, tracks }, readExportSettings(stored), new Date());
// → { format: "rekordbox", filename: "friday-at-the-blue-light.rekordbox.xml", mime: "application/xml", text: "<?xml …" }
```

## Format notes

- **Files.** `<slug>.rekordbox.xml`, `<slug>.m3u8`, `<slug>.csv`, `<slug>-buy-list.html`, `<slug>-buy-list.csv`; the slug is the list name in lowercase ASCII with dashes, else `mixinkey-set`.
- **Paths.** A track the library match found keeps its real path (`libraryPath` under the library folder); others get the filename pattern (`{artist} {title} {mix} {bpm} {key}`, `{key}` = Camelot). An empty `{mix}` leaves no "()" or dangling " - "; a mix the title already carries ("Umoya (Extended Mix)", "Hold the Light - Extended Mix") isn't repeated; `/ \ : |` become "-", `* ? " < >` and control characters go, so names are safe on macOS, Windows and FAT32/exFAT USB sticks; unicode stays (NFC). POSIX and Windows library folders both work.
- **Rekordbox XML.** One playlist named after the list, in a folder named after the DJ (under ROOT without one), keyed by TrackID. `Name` is the title with its mix credit (the XDJ-XZ shows Name, not Mix), `Tonality` the Camelot label, `AverageBpm` two decimals, `TotalTime` whole seconds, `DateAdded` today. Format rules, sources and limits: `lib/rekordbox/README.md`.
- **M3U8.** UTF-8 without a byte-order mark, LF line endings, `#PLAYLIST:<DJ> — <list>`, `#EXTINF:<seconds or -1>,<artist> - <title (mix)>`, absolute paths in the library folder's style.
- **CSV.** RFC 4180 with CRLF and a UTF-8 byte-order mark (Excel needs it for accents; Numbers, Google Sheets and `parseCsv` skip it). Cells starting with `= + - @`, a tab or CR get a leading `'` so spreadsheets don't run them as formulas (plain numbers like "-3" excepted). The set CSV has every field, including the library state ("owned", "missing", or empty when not scanned) and the mix badge into the next track.
- **Buy list.** Tracks not found in the library (all of them when it wasn't scanned; the page says so), each with a Beatport track search for the first artist, the title and the mix credit. The HTML page has no scripts or external assets; links open in a new tab.

## Getting the set onto the XDJ-XZ

1. Download the Rekordbox XML and keep it somewhere stable.
2. In Rekordbox, point the "rekordbox xml" view at the file: Preferences → Advanced → Database → rekordbox xml → Imported Library, and tick rekordbox xml under Preferences → View → Layout so it shows in the sidebar (menu names vary by version; some versions also have File → Import).
3. In the sidebar's rekordbox xml tree, open the DJ's folder, right-click the playlist and import it. Tracks whose file isn't at the exported path show as missing: relocate them (right-click → Relocate) in Rekordbox.
4. Let Rekordbox analyse the tracks, then export the playlist to the USB stick from Rekordbox. The XDJ-XZ reads Rekordbox's USB database, not M3U files; the M3U8 is for other players and for checking paths.

Tests: `*.test.ts` next to each module, on the fixture list in `export.fixture.ts` (XML/HTML specials, unicode and emoji, NFD, Windows paths, missing BPM/key/duration, mix in the title, path-hostile characters, a formula-looking title), plus 500-track and empty lists. Every export is parsed back: the XML through `parseRekordboxXml` and the format checkers in `lib/rekordbox/format.fixture.ts`, the CSVs through `parseCsv`, the M3U8 through `parseM3u8`, the HTML for balanced tags, escaped text and one link per track to buy.
