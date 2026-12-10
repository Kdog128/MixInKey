# lib/mashups — mashup and acapella finder

Phase 16 (phases 10–18 track). Pick a track and what you need for it: vocals for your instrumental, or instrumentals for your vocal. The finder ranks the other half by key fit, BPM, genre and energy. Where a Phase 11 key shift makes the keys mix, it says so. It finds ready-made acapellas, vocal mixes, instrumentals, tools and dubs, links Beatport searches for them, and saves ideas to a gig or a saved set.

Recommendations come from `lib/recs`: the finder calls `recommendNextTracks` and reads the engine's cache pool through its providers. It doesn't build a second engine. On top of the engine it adds a mashup score, version lookup and ideas.

| Module | What it does | Key exports |
| --- | --- | --- |
| `model.ts` | Shapes and Zod schemas: parts (acapella, vocal mix, vocal track, instrumental, tool, dub, instrumental track), matches, the find result, saved ideas. Client + server. | `Want`, `Part`, `PARTS`, `PART_LABEL`, `MashupTrack`, `IdeaTrack`, `Version`, `BeatportLink`, `KeyFit`, `MashupMatch`, `FindResult`, `MashupIdea`, `findSchema`, `saveIdeaSchema`, `storableImage`, `IDEA_COLUMNS`, `toIdea` |
| `versions.ts` | Song versions by title (pure): the part a release gives ("Song (Acapella)"), same-song matching, Beatport searches. | `versionKind`, `songTitle`, `sameSong`, `WANTED_VERSIONS`, `BEATPORT_VERSIONS`, `beatportSearch` |
| `rank.ts` | The mashup score (pure): key fit as is or with the smallest vocal shift that mixes (`suggestKeyShift`, ±3 semitones, −5 a semitone), ±3 BPM, a shared genre, energy closeness. 45/25/15/15; unknowns score half. `shiftedVocalKey` is where a saved shift takes the vocal, for the idea card. | `MAX_BPM_GAP`, `WEIGHTS`, `vocalKeyFit`, `shiftedVocalKey`, `sharedGenres`, `scoreMatch` |
| `find.ts` | The finder (server). It takes the engine's picks plus cache-pool tracks one key shift away. Cache tracks are held to the engine's own bar: real releases (`isNonRelease`, `detectMixSegment`) in the seed's style (`styleMatch` ≥ `MIN_STYLE`), checked only for rows already within tempo and key, at most 4 Last.fm lookups at once. A cache row's key comes from `camelot_label`, else `musical_key`. An engine pick that's also cached takes the cache row's genres. It keeps those within ±3 BPM that fit the key, adds traits, looks up versions for the best 8 and ranks them. The engine's slow research is deferred with `after()`, as on What's Next. | `findMashups`, `MATCH_LIMIT` |
| `providers.ts` | Data access: the engine's providers, ReccoBeats traits (energy, instrumentalness, genres; 40 ids per request, its limit), and versions from one rate-limited Spotify search per song (`spotifyGet`, sharing the engine's budget). Live or mock. | `MashupProviders`, `TrackTraits`, `liveMashupProviders`, `mockMashupProviders`, `getMashupProviders`, `versionsIn` |
| `mock.ts` | Mock-mode traits for the engine's fixture tracks and their versions' search results. | `MOCK_TRAITS`, `MOCK_VERSIONS` |
| `store.ts` | Saved ideas (service key, always filtered by client_id). A gig lists the ideas saved to it and to its linked sets. | `listIdeas`, `saveIdea`, `deleteIdea`, `IDEAS_NEEDS_MIGRATION_MESSAGE` |
| `client.ts` | Browser calls with the visitor header. | `findMashups`, `fetchIdeas`, `saveIdea`, `deleteIdea`, `fetchSavedSets` |

Routes: `POST /api/mashups` (find), `GET/POST /api/mashup-ideas` (`?gig_id=`), `DELETE /api/mashup-ideas/[id]`. UI: `/mashups` (Tools in the nav) and the gig page's **Mashup ideas** card, both in `components/mashups/`. **Open in Studio** on an idea hands the pair to the Studio as a mashup task (`studioTaskHref` from `lib/rmx/moments.ts`).

Rules worth knowing:
- **The vocal is always what gets shifted**, with key lock on. The Studio pitches it into the instrumental's key, formants kept.
- **Candidates the engine drops:** it leaves out keys that clash as a transition, but a pitched vocal fixes some of them (8A under a 3A vocal: −1). The cache pool brings those back.
- **Looking for vocals:** a known instrumental (ReccoBeats instrumentalness ≥ 0.5) with no vocal version is left out, because there's no vocal to take.
- **Looking for instrumentals:** every track stays, because the Studio can split stems from any track.
- **Versions** share the original's BPM and key. Beatport has no public API, so its versions are search links. The recs agent's Beatport research is now on `main` (`providers.beatportReleases`, `lib/recs/beatport.ts`). Swapping real acapella, vocal-mix and tool lookups into `beatportSearch` is the next step.

Table (`supabase/migrations/20261209070000_mashup_ideas.sql`): `mashup_ideas` holds both tracks as JSON with their parts, the vocal's key shift and a note. It's saved to a gig and/or a set (cascade on delete). Until it's applied, the store reports `needs_migration`, the cards say so, and the finder keeps working.

Tests: `versions.test.ts`, `rank.test.ts`, `find.test.ts` (the engine's own fixture providers, no network), `store.test.ts` (mock DB, missing-table fake), `qa/e2e/mashups.test.mjs`, and RLS in `qa/db/assertions-mashup-ideas.sql` (`pnpm test:db`).
