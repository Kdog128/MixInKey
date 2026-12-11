# lib/graveyard — never-play / always-play lists and the track graveyard

Phase 6b of the DJ set cycle (brief Phase 6 items 3 + 7). Two standing lists per visitor — **never play again** and **always play** — that steer research, the bench and recommendations, and the **graveyard**: every track iced in Dig, skipped at the decks or left unplayed in a played gig's pool, with ways to bring it back. The UI is `components/graveyard/` (the list menu on track cards, `/review/graveyard`).

| Module | What it does | Key exports |
| --- | --- | --- |
| `model.ts` | Pure. A mark is a `track_reactions` row with reaction `never` / `always`, no gig, and the context it was made in; the latest per track wins. Matching by Spotify id, else Dig's dedupe key. The effects' inputs: research prompt lines, the brief-cache fingerprint, the research log's note, the lookup used by ranking and recs. | `readMarks`, `graveyardIndex`, `markOf`, `markKey`, `graveyardFragments`, `graveyardFingerprint`, `graveyardNote`, `LIST_COPY`, `TrackMark`, `GraveyardLists` |
| `store.ts` | Server. Load the lists (empty before the Dig migration), set or clear a mark (one list per track). | `loadGraveyard`, `setTrackMark` |
| `archive.ts` | Pure. Lays the graveyard out in three plots (iced, skipped, never played; one plot per track; most repeated first), leaves out tracks on a list, and notes where a track is back in an upcoming gig's pool (`back_in`). | `buildArchive`, `Grave`, `GraveTrack`, `GraveyardArchive`, `PLOT_ORDER` |
| `archive-store.ts` | Server. Gathers the archive's inputs (played sets, their pools, standing Dig 🧊s, the lists, upcoming gigs); thaws a track (deletes its Dig 🧊s and undoes what they taught the taste profile, a gig at a time, each in one transaction through `recs_record_reaction`); adds a track to an upcoming gig's pool (`importToPool`). | `loadArchive`, `thawTrack`, `reviveToPool` |
| `client.ts` | Browser. One shared copy of the lists per page (`useGraveyard`, `useSyncExternalStore`), `setMark` with its toast, `markInput` (card track → route body), the archive calls. | `useGraveyard`, `setMark`, `markInput`, `fetchArchive`, `bringBack` |

## Routes

- `GET /api/graveyard` → `{ never, always }` (empty without a client id or before the migration).
- `PUT /api/graveyard` `{ track, list: "never" | "always" | null, context }` → the lists. `context`: `pool`, `bench`, `set`, `perform`, `review`, `graveyard`.
- `GET /api/graveyard/archive` → `{ graves, lists, targets }` (targets: the visitor's digging / planned / prepped gigs).
- `POST /api/graveyard/archive` `{ action: "thaw", spotify_id }` or `{ action: "pool", gig_id, track }` → the counts and the archive after it.

Every query is filtered by the caller's `x-client-id` (the routes use the service key; RLS on `track_reactions` is defense in depth). No migration: Phase 1's `track_reactions` check already allows `never` / `always` and a free-form context.

## Effects

- **Research** (`lib/dig/research.ts`, `refill.ts`): `graveyardFragments` adds "Always-play staples …" and "Never play again …" lines to the prompts, never-play tracks join the run's don't-suggest lists, the brief cache key includes `graveyardFingerprint`, and the run's log says "Your lists: leaving out …; leaning toward …".
- **Bench ranking** (`lib/dig/rank.ts`): never-play −10 and last, always-play +3, an always-play artist +1; never-play candidates are dropped before the bench.
- **Recommendations** (`lib/recs-client.ts`, our adapter — `lib/recs/` is the recs agent's and untouched): never-play picks are dropped, always-play ones (and their artists) go first.
