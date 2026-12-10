# `lib/rekordbox/` — Rekordbox XML

Reads and writes Rekordbox's `rekordbox.xml` (File → Export Collection in xml format). Pure TypeScript: it runs in the browser (imports never upload the file), in Node and on the server, with no DOMParser.

| File | What |
| --- | --- |
| `xml.ts` | `scanXml(text, { open, close })`: a streaming tag scanner (attributes, entities, well-formedness with line numbers). No tree, so a 10 000-track collection with cue points stays small. `escapeXml(text)`: attribute-safe text for writing. |
| `parse.ts` | `parseRekordboxXml(xml)` → `{ product, tracks, playlists }`. `TRACK` attributes (`TrackID`, `Name`, `Artist`, `AverageBpm`, `Tonality`, `TotalTime`, `Location`, …, every raw attribute in `attributes`), playlists depth-first with their folder `path`, keys resolved by `TrackID` (`KeyType="0"`) or `Location` (`KeyType="1"`), unknown keys counted in `missing`. `locationPath()` turns a `Location` URI into a file path. `RekordboxError` carries a message for the DJ. |
| `serialize.ts` | `serializeRekordboxXml({ product, tracks, playlists })`: the inverse of the parser. Tracks are raw `attributes` (written in the spec's order, `ATTRIBUTE_ORDER`, then unknown ones), playlists sit under their folder `path` and are keyed by TrackID. A parsed library fits as is, so parse → serialize keeps every attribute; beat grids, cues, empty folders and unresolved keys aren't kept. |
| `enrich.ts` | Phase 3's import: `searchQuery`, `pickMatch` (base title + a shared artist word; an exact title wins, a prefix only when the lengths agree), `enrichTrack` (Rekordbox's BPM/key win, the pipeline fills id, artwork, album, duration; both readings in `sources`; unmatched → `unmatchedId`, `rekordbox:<fingerprint of the file>`, since TrackIDs repeat across collections). |

Who uses it:
- **Phase 3 (Plan):** the Rekordbox import on the Set Planner and the gig page (`components/plan/rekordbox-import.tsx`): pick a playlist, import it into the working set or a gig's pool, each track enriched through search → features → Camelot.
- **Phase 4 (Prep):** `lib/export/rekordbox.ts` maps a set onto `serializeRekordboxXml` for the "Rekordbox XML" export.
- **Phase 12 (Rekordbox history → auto review, the other track):** reuses `parseRekordboxXml` for the `HISTORY` playlists (`playCount`, `dateAdded` and the raw attributes are kept for it), and can write with `serializeRekordboxXml`.

## Format rules

From AlphaTheta / Pioneer DJ's "XML file format for playlists sharing" ([PDF](https://cdn.rekordbox.com/files/20200410160904/xml_format_list.pdf); the attribute table is mirrored at [pyrekordbox](https://pyrekordbox.readthedocs.io/en/latest/formats/xml.html)). The writer follows each rule, and `rekordboxFormatProblems` in `format.fixture.ts` checks it in the tests:

- UTF-8 with `<?xml version="1.0" encoding="UTF-8"?>`; the root is `DJ_PLAYLISTS Version="1.0.0"`.
- `PRODUCT` has `Name` (shown in the DJ app), `Version` and `Company`.
- `COLLECTION Entries` is the number of `TRACK` elements.
- **"Location is essential for each track"**: a URI with the file name, `file://localhost/` + the path (`file://localhost/C:/…` on Windows), percent-encoded (`%20` for spaces).
- `TotalTime` is whole seconds; `AverageBpm` a decimal with a dot (`128.00`); `DateAdded`, `DateModified` and `LastPlayed` are `yyyy-mm-dd`; `Rating` is 0/51/102/153/204/255 (0–5 stars); `Size`, `Year`, `BitRate`, `PlayCount`, `DiscNumber` and `TrackNumber` are integers; `Colour` is `0xRRGGBB`.
- `PLAYLISTS` holds one `NODE Type="0" Name="ROOT"`. `NODE Type="0"` is a folder whose `Count` is its number of child nodes; `NODE Type="1"` is a playlist whose `Entries` is its number of `TRACK`s.
- A playlist's `KeyType` is 0 (each `TRACK Key` is a collection `TrackID`) or 1 (a `Location`); every key must match a collection track.
- Attribute text is escaped (`& < > " '`); tabs and line breaks are written as `&#9;`/`&#10;`/`&#13;` so they survive attribute normalisation, and characters XML 1.0 forbids are dropped. `xmlSyntaxProblems` in `format.fixture.ts` checks that independently of `scanXml`.
- `Tonality` is free text: Rekordbox shows the string it gets ("Am", or "8A" for Camelot) until it analyses the file again.

**Limits.** The output hasn't been imported into a real Rekordbox yet: it's checked against the spec above, our parser and a real-looking Rekordbox 6 export (`REKORDBOX_EXPORT`). Rekordbox matches tracks by `Location`, so a track whose file isn't at that path shows as missing until the DJ relocates it (right-click → Relocate) in Rekordbox.

Tests: `rekordbox.test.ts` (fixture XML strings: attributes, entities, folders, both key types, missing keys, malformed files, a 5 000-track library) and `serialize.test.ts` (`escapeXml`, the exact output shape, parse → serialize → parse of `REKORDBOX_EXPORT`, attribute order, special characters, folders, a 5 000-track library, and that the checkers catch each broken rule).
