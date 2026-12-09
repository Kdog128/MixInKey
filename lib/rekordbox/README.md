# `lib/rekordbox/` — Rekordbox XML

Reads Rekordbox's `rekordbox.xml` (File → Export Collection in xml format). Pure TypeScript: it runs in the browser (imports never upload the file), in Node and on the server, with no DOMParser.

| File | What |
| --- | --- |
| `xml.ts` | `scanXml(text, { open, close })`: a streaming tag scanner (attributes, entities, well-formedness with line numbers). No tree, so a 10 000-track collection with cue points stays small. |
| `parse.ts` | `parseRekordboxXml(xml)` → `{ product, tracks, playlists }`. `TRACK` attributes (`TrackID`, `Name`, `Artist`, `AverageBpm`, `Tonality`, `TotalTime`, `Location`, …, every raw attribute in `attributes`), playlists depth-first with their folder `path`, keys resolved by `TrackID` (`KeyType="0"`) or `Location` (`KeyType="1"`), unknown keys counted in `missing`. `locationPath()` turns a `Location` URI into a file path. `RekordboxError` carries a message for the DJ. |
| `enrich.ts` | Phase 3's import: `searchQuery`, `pickMatch` (base title + a shared artist word), `enrichTrack` (Rekordbox's BPM/key win, the pipeline fills id, artwork, album, duration; both readings in `sources`; unmatched → `rekordbox:<TrackID>`). |

Who uses it:
- **Phase 3 (Plan):** the Rekordbox import on the Set Planner and the gig page (`components/plan/rekordbox-import.tsx`): pick a playlist, import it into the working set or a gig's pool, each track enriched through search → features → Camelot.
- **Phase 4 (Prep):** adds the serializer (export a set as `rekordbox.xml`) next to the parser.
- **Phase 12 (Rekordbox history → auto review, the other track):** reuses `parseRekordboxXml` for the `HISTORY` playlists (`playCount`, `dateAdded` and the raw attributes are kept for it).

Tests: `rekordbox.test.ts` (fixture XML strings: attributes, entities, folders, both key types, missing keys, malformed files, a 5 000-track library).
