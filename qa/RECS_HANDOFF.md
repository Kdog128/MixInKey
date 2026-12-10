# Recommendation engine — handoff

Everything another agent (Codex, OpenCode, a human) needs to pick this up.
Kept current at the end of every part. Log of decisions: `qa/RECS_LOG.md`.

## Status

| Part | Branch | Base | State |
| --- | --- | --- | --- |
| 1. What's Next fix | `murmur/recs-1-whats-next-fix` | `main` | **Merged** ([#3](https://github.com/Kdog128/MixInKey/pull/3)) |
| 2. Spotify playlist source | `murmur/recs-2-spotify-playlists` | `main` | **Merged** ([#6](https://github.com/Kdog128/MixInKey/pull/6)) |
| 2a. Quality fixes (owner report) | `murmur/recs-2a-quality` | `main` | **Merged** ([#9](https://github.com/Kdog128/MixInKey/pull/9)) |
| 2b. DJ sets + Beatport | `murmur/recs-2b-sets-and-beatport` | recs-2a | **Merged into 2a** ([#11](https://github.com/Kdog128/MixInKey/pull/11)), reached `main` with 2a |
| 3. Claude agent + MCP | `murmur/recs-3-agent-and-mcp` | recs-2a | **Merged** into `main` through [#50](https://github.com/Kdog128/MixInKey/pull/50) (first merged into 2a as [#28](https://github.com/Kdog128/MixInKey/pull/28), after 2a had reached `main`) |
| 4. Unified engine | `murmur/recs-4-unified-engine` | `main` | PR open ([#65](https://github.com/Kdog128/MixInKey/pull/65); first reviewed as [#32](https://github.com/Kdog128/MixInKey/pull/32)) |
| 5. Recs lab + golden set | `murmur/recs-5-lab` | `main` | PR open ([#66](https://github.com/Kdog128/MixInKey/pull/66); contains #65, so its diff shrinks to part 5 once #65 merges) |
| 6. 🔥/🧊 personal ranking | `murmur/recs-6-reactions` | `main` | PR open ([#97](https://github.com/Kdog128/MixInKey/pull/97); contains part 5) |
| 7. Library + set history | `murmur/recs-7-library-history` | `main` | PR open ([#101](https://github.com/Kdog128/MixInKey/pull/101); contains part 6) |
| 8. Vibe chips | `murmur/recs-8-vibe` | `main` | PR open ([#106](https://github.com/Kdog128/MixInKey/pull/106); contains part 7); energy from ReccoBeats, not Essentia (see Known issues) |
| 9. Label & remixer graph | `murmur/recs-9-label-graph` | `main` | PR open ([#111](https://github.com/Kdog128/MixInKey/pull/111); contains part 8) |
| 10. Variety | `murmur/recs-10-variety` | `main` | PR open ([#115](https://github.com/Kdog128/MixInKey/pull/115); contains part 9) |
| 11. New this week | `murmur/recs-11-new-this-week` | `main` | PR open (contains part 10) |

Every part targets `main`; no stacked bases. A part that needs the previous
one branches from it but still opens its PR against `main`, so merging any
of them can't strand the rest. Parts 3 and 4 were stranded when their stacked
PRs merged into branches that were no longer headed to `main`. No production
database changes; the migrations below are files only.

## Run it

```bash
pnpm install
pnpm test              # Vitest, no keys needed
pnpm dev:mock          # MOCK_APIS=1 next dev — engine runs on fixtures
```

Mock-mode scene for What's Next: open
`/?a=mock-witch-doctor-mixed&b=mock-dont-believe-it`. The search/features routes
are NOT mocked on these branches (the other agent's `lib/mock` covers them), so
in a no-key browser session stub `/api/tracks/metadata` and
`/api/spotify/features` (see the Playwright notes in the PR description).

## Where things are

- Engine: `lib/recs/` (see `lib/recs/README.md`).
- Route: `app/api/recommendations/next-track/route.ts`. Response:
  `{ tracks[], sources_used[], empty: {code, message} | null, seed: {mix_segment, mashup, low_confidence, originals[]}, notes[] }`. Sources: `sets`, `beatport_chart`, `own_playlists`, `playlists`, `lastfm_track`, `lastfm_artist`, `cache`, `agent`. Each pick has `source`, `sources` (every source that found it, strongest first), `score`, `reason`, optional `label` and `links: {tracklist?, beatport?}`.
  Request adds optional `widen: true` and `exclude_spotify_ids` (re-roll; the Set Planner sends the whole set). Requests with exclusions skip the `next_track_cache` table.
- UI: `NextTrackSection` in `components/compatibility-card.tsx` (compact list in the dashboard's right column; `pairedWith` = Track 1, label), `components/setlist-recommended-next.tsx` (Set Planner, one pick at a time), `components/next-track-evidence.tsx` (reason, the two strongest source badges with all of them on hover, and Tracklist/Beatport links, for What's Next, Bridge and the Set Planner) and `components/tracklist-import.tsx` (paste a set).
- Quality bar: `grade()` in `lib/recs/next-track.ts` (`QUALITY_WEIGHTS`, `MIN_STYLE`, `MIN_QUALITY`) + `lib/recs/style.ts`. Request takes `paired_with` (Track 1) so neither track nor any mashup part comes back.
- Unified engine: `getRecommendations` in `lib/recs/engine.ts` (modes `next`, `bridge`, `set`, `bench`; weights and the blend table in `lib/recs/README.md`). What's Next (`next-track` route, cache key `next:v5:<seed>:<pair>:<energy>:<popularity>`) and Bridge (`bridge` route: an engine bridge first, then the cache path; cache key `bridge:path:v3:<from>:<to>`) both call it, and so does the Set Planner's Recommended Next (through the `next-track` route, with the whole set excluded). Dig and the bench are the other agent's to wire (`lib/recs-client.ts` still calls `recommendNextTracks`).
- AI picks: `lib/recs/agent/` (tools, run, guardrails, mock Claude), route `app/api/recommendations/agent/route.ts` (`{ seeds[], paired_with?, context?, count, exclude?, cached_only? }` → `{ status, picks[], dropped[], tool_calls, tokens, model, paused_reason?, message?, cached? }`), UI `AiPicks` in `components/compatibility-card.tsx`.
- MCP: `app/api/mcp/route.ts` + `lib/recs/mcp-server.ts`; setup and clients in `docs/MCP.md`.
- Reactions: `lib/recs/personal.ts`; `POST /api/recommendations/react` (`{ track: { spotify_id, name, artist }, reaction: "fire" | "ice" | null }`, needs `x-client-id`); the next-track route reads the visitor's signals (header) and the browser's `reactions` map from the body, and skips the shared `next_track_cache` when there are any. UI: `ReactionButtons` (🔥/🧊 toggles) in `NextTrackRow`; the browser record is `lib/set-feedback.ts`, shared with the Set Planner. Uses the existing Dig tables (`track_reactions`, `taste_profiles`), saved together by `recs_record_reaction()` (new, add-only) so each reaction is learned once. The browser also sends when it made each reaction (`reacted_at`, from `mixinkey:set-feedback-at`), so a newer stored reaction to the same song (another device or release) wins over an older browser one.
- Library and history: `lib/recs/library.ts` (browser: `liftOwned` over `count: 6` picks when `lastLibrary()` has a scan; `in_library` → the chip in `components/next-track-evidence.tsx`); set history is `played` in `lib/recs/personal.ts` (`perform_sessions` mode `perform`, last 3 by `started_at`, their `track_started` events). The next-track route takes `count` (1–10; only 3 is cached).
- Recs lab: page `app/recs-lab/page.tsx` + `components/recs-lab.tsx`, API `app/api/recs-lab/route.ts` (`GET` → `{ seeds, ratings, runs, engine }`; `POST { action: "run", seed_id }`, `{ action: "rate", seed_id, pick, rating: 1 | -1 | 0 }`, `{ action: "score" }`; header `x-recs-lab-token`), code in `lib/recs/lab/`. Score every engine change with `pnpm recs:score` (fixture set) and, once deployed, **Score engine** in the lab (real set); put both in the PR.
- Playlist co-occurrence: `lib/recs/playlists.ts` (+ `deezer-playlists.ts`, `scan-cache.ts`). Spotify access facts: `qa/SPOTIFY_ACCESS.md`.

## Migrations (files only; this agent applies nothing)

`pnpm test:db` applies them to a throwaway local Postgres and runs `qa/db/assertions-recs.sql` (RLS on, no policies, visitors can't read or write).

| File | Creates | Notes |
| --- | --- | --- |
| `supabase/migrations/20261210020000_recs_record_reaction.sql` | `recs_record_reaction()`, `taste_profiles.learned_overflow`, `taste_profiles.learned_reset_at` | Add-only: a function executable by `service_role` only, and two new columns (under `taste_profiles`' existing RLS). Saves a 🔥/🧊 and the learned taste in one transaction, only if the rows and taste it was worked out from are still current, so a double tap is learned once and a request that dies half way leaves nothing. What's Next and Dig's pool reactions both save through it (`p_context` `recs` or `dig`, with the gig). `learned_overflow` keeps what the ±5 cap holds back, and both What's Next and Dig maintain it, so taking reactions back in any order is exact. `learned_reset_at` is set by the Taste page's reset; each reaction notes the value it was learned under, so one learned before a reset (even mid-reset) takes nothing back. Without it, reactions save in separate writes, as before, and an undo past the cap or after a reset can be off. |
| `supabase/migrations/20261210010000_recs_golden.sql` | `recs_golden_seeds` (seeded: the test pair + 20 tracks), `recs_golden_ratings`, `recs_golden_runs` | RLS on, no policies. Without it the lab uses `GOLDEN_SEEDS` from code and keeps ratings and runs in memory per instance (lost on redeploy). Add seeds by inserting rows. |
| `supabase/migrations/20261209030000_recs_research.sql` | `dj_sets`, `recs_research_cache`, `recs_ai_usage`, `recs_ai_take_run()` | RLS on, no policies; function executable by `service_role` only. Without it: memory per instance, and **paid AI calls stay off on Vercel** (a per-instance cap would multiply across instances). Kdog128/MixInKey#50 reports it as already applied on production. |
| `supabase/migrations/20261209010000_playlist_scan_cache.sql` | `playlist_scan_cache` | RLS on, no policies (server-only via secret key). The app works without it (memory cache only). |

## Env vars

| Var | Used for | Required |
| --- | --- | --- |
| `MOCK_APIS=1` | fixture providers | no |
| `LASTFM_API_KEY` | similar tracks/artists, genres | live |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_MARKET` | search, track metadata | live |
| `RAPIDAPI_KEY` | SoundNet BPM/key fallback | optional |
| `SPOTIFY_RECS_BUDGET` | recs Spotify calls per 30 s per instance (default 60) | optional |
| `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY` | Claude web research (DJ sets, Beatport) and AI picks | for AI features |
| `RECS_AGENT_ENABLED`, `RECS_AGENT_VISITOR_DAILY_CAP` (5), `RECS_AGENT_GLOBAL_DAILY_CAP` (100), `RECS_AGENT_MAX_TOOL_CALLS` (20), `RECS_AGENT_MAX_ITERATIONS` (10), `RECS_AGENT_TIMEOUT_MS` (45000), `RECS_AGENT_CACHE_TTL_HOURS` (24), `RECS_AGENT_EFFORT` (medium), `RECS_AGENT_WEB_SEARCH` (on) | AI picks limits | optional |
| `MCP_TOKEN` | bearer token for `/api/mcp` (unset = MCP off) | for MCP |
| `MCP_RATE_PER_MINUTE` (60), `MCP_DAILY_CAP` (1000) | MCP limits per token | optional |
| `RECS_LAB_TOKEN` | key for `/recs-lab` (unset = lab off; not needed in mock mode) | for the lab |
| `RECS_AI_PROVIDER`, `RECS_AI_MODEL` | force `anthropic`/`gateway`; model (default `claude-opus-5-5`, gateway `anthropic/claude-opus-5.5`) | optional |
| `RECS_RESEARCH_ENABLED`, `RECS_RESEARCH_DAILY_CAP`, `RECS_RESEARCH_EFFORT`, `RECS_RESEARCH_TIMEOUT_MS`, `RECS_AI_FALLBACKS` | research switch, lookups/day (60), effort (low), timeout (50 s), refusal fallbacks (on, Anthropic API only) | optional |
| `SPOTIFY_REDIRECT_URI` | OAuth; scope now includes `playlist-read-private` | for own playlists |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | `tracks_cache`, `next_track_cache` | live |

## Known issues / next steps

- The label edge relies on Spotify search's `label:"…"` filter, which works but isn't in Spotify's documented filter list. If it stops working, the label edge returns nothing and the remix edges still work. The seed's label comes from its Beatport release (research-backed), so the edge is empty until that research has run once.

- **Vibe energy isn't from Essentia.** The owner asked for vibe matching from Essentia, but Essentia here only extracts BPM and key, in the browser, from 30 s previews (`lib/essentia-client.ts`), and `tracks_cache` has no energy column. The vibe uses ReccoBeats' audio-feature energy (`providers.energies`), the same source as the mashup finder. Essentia energy needs: an energy/danceability descriptor in the analysis worker, a nullable `energy` column on `tracks_cache` (migration), `/api/tracks/essentia` saving it, and `energies` preferring it. Even then it would only cover tracks someone analysed in a browser, so ReccoBeats stays the fallback.

- `getBpmCompatibility` in `lib/camelot.ts` scores any ratio < 2.1 as half-time (see log). The engine uses `bpmGap` instead; the shared function still needs a fix.
- Live check (production, after #3): DON'T BELIEVE IT (`5TbTOkgK8UAjtjIuIVPAjE`, 128 BPM, 4B) returns 3 cache-pool picks. Last.fm contributes nothing on production, probably because `LASTFM_API_KEY` is missing or invalid on Vercel; check the logs. Reproduce with `curl -X POST https://mixinkey.vercel.app/api/recommendations/next-track -H 'content-type: application/json' -d '{"track2":{"spotify_id":"5TbTOkgK8UAjtjIuIVPAjE","camelot":"4B","bpm":128,"name":"DON'"'"'T BELIEVE IT","artist":"John Summit, Absolutely"}}'`.
- Spotify tier unknown: run `scripts/check-spotify-access.mjs` with the app's credentials. If `/playlists/{id}/items` on someone else's playlist works, the public co-occurrence source uses Spotify; otherwise it uses Deezer.
- DJs who connected Spotify before this change must reconnect to grant `playlist-read-private`; until then What's Next shows a reconnect note.
- When `murmur/phase-*` lands, `lib/recs/mock/providers.ts#isMockMode` can delegate to `lib/mock/env.ts`.
