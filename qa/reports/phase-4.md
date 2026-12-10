# Phase 4 report — Prep

Branch `murmur/phase-4-prep` (from `murmur/phase-3-plan`; `origin/main` had nothing new when Phase 4 started or at the PR). PR Kdog128/MixInKey#22 (base `murmur/phase-3-plan`, stacked on Kdog128/MixInKey#21). The first Phase 4 agent was killed by an orchestrator crash after building most of it; its last piece was recovered as the WIP commit `ee94e95`, which a second agent verified, fixed and finished. Every number below was measured in this VM on 2026-12-09; "before" is the Phase 3 head (c9e13df).

No migration: Phase 1's `gigs.prep jsonb` and `taste_profiles.export_settings jsonb` columns hold Prep's state. No new dependency: the tag readers, CSV/M3U8/XML writers and parsers are small pure modules (a tag library such as `music-metadata` would have added a Node-first dependency for five container formats we read only the head of), and Essentia.js was already in the app.

## What changed, and why

1. **Exports** (`lib/export/`, `lib/rekordbox/serialize.ts`, `components/prep/export-dialog.tsx`). One dialog, on the gig's Prep and in the Set Planner, built in the browser from the DJ's settings:
   - **Rekordbox XML**: `DJ_PLAYLISTS` 1.0.0, the tracks in COLLECTION and one playlist (KeyType 0) inside a folder named after the DJ. Name carries the mix credit (the XDJ-XZ shows Name, not Mix), Tonality the Camelot key, AverageBpm two decimals, Location a `file://localhost/…` URI. Every rule of AlphaTheta's "XML file format for playlists sharing" is checked by `lib/rekordbox/format.fixture.ts` and every export is parsed back with `parseRekordboxXml`; parse → serialize of a real-looking Rekordbox 6 export keeps every attribute (so Phase 12 can reuse the writer).
   - **Settings like Krate's**: library folder (POSIX or Windows, `~` refused), filename pattern (`{artist} {title} {mix} {bpm} {key}`; needs `{title}`; path-hostile characters replaced so names work on FAT32/exFAT sticks), DJ name. Saved per visitor (`GET/PUT /api/export-settings`), kept in the browser before the database update. A track the library scan found keeps its real path; the rest follow the pattern.
   - **M3U8** (UTF-8, `#EXTINF`, absolute paths), **CSV with every field** (23 columns, including library state, Beatport search link and the mix badge into the next track; RFC 4180, a BOM for Excel, a formula-injection guard), and the **Beatport buy list** as an HTML page of search links (no scripts) or a CSV.
   - Exporting a gig's set (from Prep or from the planner while the set is linked) ticks that gig's "Export done".
2. **Local library match** (`lib/library/`, `components/prep/library-panel.tsx`, `use-library-match.ts`, `lib/library/store.ts`). "Choose your music folder" uses the File System Access picker where it exists (Chrome, Edge) and an `<input webkitdirectory>` elsewhere. Tags are read in the browser from the head of each file (ID3v2.2–2.4 and v1, MP4/M4A, FLAC, WAV, AIFF; the filename fills what tags lack, and is all there is for Ogg/Opus), 8 files at a time with progress. The panel says "You own 4 of 6 in the set; 2 to buy", with To buy / Owned / All tabs, a Set / Set + pool switch, the owned file's path or a Beatport search per track, and "another version" when only a different mix was found. Only the tag index is kept (IndexedDB, per folder, with the picker's handle so Rescan doesn't ask for the folder again); a rescan reuses unchanged files. The owned list is saved on the gig for its checklist. No request carries file bytes (asserted in the e2e).
3. **Key/BPM from an uploaded file** (`analyzeFile` in `lib/essentia-client.ts`, `components/prep/file-analysis.tsx`). Prep lists every track missing a BPM/key or with a low-confidence reading, in set order. Drop or pick your copy: the browser decodes it and Essentia reads it in the existing Web Worker, with progress by stage (reading, decoding, loading Essentia, tempo, key) and Cancel. The result ("Your file: 123.9 BPM · 11A (F♯ minor)") replaces the listed reading only on "Use …"; then the track cache and the pool row get it (confidence high, source "Your file (Essentia)", `POST /api/gigs/[id]/pool/[trackId]/reading`). The row stays listed, marked fixed.
4. **Tap tempo** (`lib/tap-tempo.ts`, `components/tap-tempo.tsx`). Every BPM in our territory opens a pad: tap or press T; median interval with stray taps dropped, reset after 2 s without a tap, "steady" after 6 consistent taps, and the reading against the listed BPM (match within 3%, half time, double time, or ±n BPM). On pool and bench rows, set rows (desktop and phone), What's Next / fits / Recommendations cards, Favorites, the Perform launcher's running order and Prep.
5. **Waveform on hover** (`lib/waveform.ts`, `components/waveform-peek.tsx`). The 30-second preview decoded with an OfflineAudioContext into 96 peaks, cached in memory and IndexedDB (about 100 bytes a track, no audio), at most two loads at a time, drawn behind pool/bench rows, set rows and track cards in the app's purple → blue. It shows after a 150 ms hover (a mouse sweeping down a list doesn't load every track), on keyboard focus, and on a tap on phones; the played part brightens while a preview plays.
6. **Prep checklist per gig** (`lib/prep/`, `components/prep/prep-section.tsx`, `use-gig-prep.ts`, `/prep`). Four items, each opening its fix: every track owned (the library panel), no missing BPM or key (file analysis + tap tempo; low confidence is listed but doesn't block), no red transitions left (each Hard Transition acknowledged with "I'll handle it live" or fixed in the planner, which opens at that transition; RMX's key-shift fix is shown where the planner's "RMX this set" has one, and RMX moments marked done or dismissed count), and an export downloaded. It checks the gig's linked set, else its pool. All four → the gig moves to **prepped** with "Perform this set". `gigs.prep` is merged key by key through `PATCH /api/gigs/[id]` so the panels don't overwrite each other. `/prep` lists upcoming gigs (digging, planned, prepped) with their checklist at a glance.
7. **Navigation**: Prep is in the sidebar and the phone bar (`lib/nav-items.ts`), where it takes the slot Mix (Compatibility) had; Compatibility leads the Tools sheet. The planned gig's next-step line now points to Prep.

Judgment calls (also in `qa/LOG.md`):
- An empty gig (no set, nothing dug) ticks nothing but the export: there's nothing to prep.
- The first item still to do opens once when the checklist loads; after that only the DJ opens and closes items. Following "first to do" live folded the library panel away the moment a scan finished.
- The library panel counts what the checklist checks (the set when linked), with a switch to set + pool, rather than "4 of 50" next to a checklist saying "4 of 6".
- A confirmed reading can create a new hard transition (Salt on the Window 8A → 11A clashes with the 8A before it); the checklist flags it rather than hiding it — the e2e walks through exactly that.
- Tap tempo is not put inside the Energy Arc's hover card (a popover in a hover card) or Fill the gaps' bridge rows (each row is one insert button), nor in other agents' files (Compatibility card, Studio).
- SWC drops the leading space of a JSX text that contains an HTML entity ("XDJ-XZ:in Rekordbox", and Phase 3's spinner glued to "Adding the recs engine's picks"). Our texts now use ’; the same bug shows in the Studio's "the {n}MB model" (`components/studio/track-slot.tsx`, the phases 10–18 track's file) and is left to them.

## Getting the set onto the XDJ-XZ (honest notes)

The dialog and `lib/export/README.md` say the same: download the Rekordbox XML; in Rekordbox point the "rekordbox xml" view at it (Preferences → Advanced → Database → rekordbox xml, and show it under Preferences → View → Layout; names vary by version, some have File → Import); import the playlist from the DJ's folder in that tree; let Rekordbox analyse; export the playlist to the USB stick from Rekordbox. The XDJ-XZ reads Rekordbox's USB database, not M3U files, so the M3U8 is for other players and for checking paths. Rekordbox finds tracks by file path: one whose file isn't at the exported Location shows as missing until relocated (right-click → Relocate). Scanning the music folder first means owned tracks carry their real path; the library folder setting must be the folder's full path as Rekordbox sees it (a browser can't tell us that).

**Not verified for real:** no Rekordbox, XDJ-XZ or DDJ-400 in this VM, so the XML has been checked against the published format, our parser and a real-looking Rekordbox 6 export, not imported into Rekordbox. The library scan ran on synthetic tagged files, not a real music library. The File System Access picker can't be driven by headless Playwright; its directory walk is unit-tested with fake handles and the `<input webkitdirectory>` path is e2e-tested.

## Before/after pairs

Both sides in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-4 --pairs --base-mock --base-dir=/home/murmur/wt-phase4-before --base-ref=origin/murmur/phase-3-plan`; scenes in `qa/scenes.mjs`, the Prep set and music folder in `qa/prep-fixture.mjs`). The gig-page states share one "before" (Phase 3 has no Prep step; the Dig section follows the Build card) so no two halves look alike. Every composite was inspected before upload.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | New Prep stage: `/prep` lists upcoming gigs with their four-item checklist; Prep in the sidebar (before: 404) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/3c31c651-e4d8-4453-ac28-ee28f8aab3e4 |
| 02 | Phone bar: Prep joins Dig · Plan · Perform; Mix (Compatibility) moves to the Tools sheet | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/1829f045-968f-4a6c-9042-650bb0ac8178 |
| 03 | The gig page's Prep step, five states: at rest (0 of 4); library scanned (4 of 6, 2 to buy with Beatport links); Essentia reading your file (123.9 · 11A vs the listed 122 · 8A, replace only on confirm); red transitions acknowledged one by one, with RMX's fix; all four ticked → prepped | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/fc8d99fb-214e-45ba-a30a-a92423e46f14 |
| 04 | Export from the Set Planner (same dialog as Prep): Rekordbox settings, Rekordbox XML, M3U8, CSV, buy list page/CSV, the XDJ-XZ note | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/73d4f769-c9fe-47ed-99c5-2e7828bcc138 |
| 05 | Tap tempo on a pool row's BPM: six taps → 119.3, "Matches the listed 121", ½ and 2× | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/48be9882-ef6a-49c7-a7aa-16b1f6b8dc30 |
| 06 | Waveform on hover over a set row (before: nothing) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/6be8d3c6-8a8e-463b-9d04-86583cb833d3 |

Not pictured (same change on another surface, or covered by e2e/numbers): tap tempo on Favorites, set rows, cards and the Perform launcher; waveforms on pool rows and cards; the export dialog on the gig page (same component as 04); the Set + pool switch; the planned gig's next-step line.

## Numbers

**Tests** (before = Phase 3 head):

| Check | Before | After |
| --- | --- | --- |
| Vitest | 765 passed + 2 todo | 1098 passed + 2 todo |
| e2e (`pnpm test:e2e`, mock mode, own server) | 44 | 48 (+4 in `qa/e2e/prep.test.mjs`) |
| `lib/export` / `lib/library` / `lib/prep` / `lib/rekordbox` statement coverage | — / — / — / (parser only) | 100% / 94.1% / 100% / 97.8% |
| All files statement coverage (`pnpm test:coverage`) | 75.4% | 76.1% (browser-only `lib/waveform.ts` loading, `lib/idb-store.ts` and the Essentia client are covered by e2e instead) |
| `pnpm lint` | 0 errors, 19 warnings | 0 errors, 19 warnings |
| `tsc --noEmit` | 3 (compatibility-card) | 3 (compatibility-card) |
| `pnpm test:db` | 187 | 187 (no migration) |

**Speed** (production build in mock mode, headless Chromium, this VM; `qa/prep-fixture.mjs`-style synthetic files):

| What | Time |
| --- | --- |
| Library scan, 1 000 ID3-tagged files, first scan | 0.90 s |
| Rescan of the same folder (unchanged files reused) | 0.24 s |
| Essentia on a 30 s WAV (2.6 MB), cold worker | 1.02 s |
| Essentia, warm worker | 0.48 s |
| Waveform, first hover → drawn (mock preview synthesized on the server, then decoded) | 1.98 s |
| Waveform after a reload (IndexedDB cache) | 0.30 s |

**Health walk** (`qa/capture.mjs` against the head, desktop + mobile; its Prep step now opens Blue Light Friday's Prep, scans a folder and exports): 38 ok, 0 failed, 2 skipped (Review, Phase 6); 6 console errors, all the known `/api/spotify/recently-played` 401s without Spotify OAuth; 0 page errors. Log: `qa/console/phase-4.log`.

## E2E (`qa/e2e/prep.test.mjs`)

1. Prep a gig: a six-track set linked to Blue Light Friday → checklist 0 of 4 → library scan through the folder input (two files by tags, two by filename, a non-set track, a text file) → "You own 4 of 6 in the set; 2 to buy", the two Beatport links, owned paths, Set + pool "4 of 50" → Essentia reads a synthesized 124 BPM F♯ minor clip as 123.9 BPM 11A, replaces 122 · 8A only on "Use", the pool row is high confidence → the new reading makes a third hard transition, all three acknowledged → Rekordbox XML (structure, DJ folder, real path for an owned track, pattern path for a missing one, the confirmed BPM), M3U8, CSV (columns, library state), buy list HTML (only the two missing) and CSV, each downloaded and parsed back → buy the last two, rescan → **prepped**; no request carried file bytes.
2. Tap tempo on a pool row (six T presses 500 ms apart → 118–122, "Matches the listed 121", 6 taps · steady) and the waveform on hover (96 bars, cached in IndexedDB).
3. The Set Planner's export (M3U8 entries in set order) ticks the linked gig's "Export done".
4. `/prep` on a phone: both gigs with their checklist (2 of 4; 0 of 4 · nothing to check yet), opening a gig scrolls to its Prep.

## Coordination

- **Phase 12 (Rekordbox history, phases 10–18 track):** `lib/rekordbox/` now reads and writes; `serializeRekordboxXml` keeps every attribute of a parsed library.
- **Phase 15 (Beatport cart & exact-release buy list):** builds on `toBuy`, `beatportSearchUrl` and the library match (`lib/library/match.ts`, `gigs.prep.owned`). Our buy list stays search links only.
- **RMX this set (Phase 18):** Prep reads its moment status (`lib/rmx/status`) so a clash RMX marked done or dismissed counts as acknowledged, and shows its fix.
- **Compatibility dashboard agent:** the Compatibility card's BPM has no tap tempo (their file); `TapTempo` is a drop-in wrapper for it.
