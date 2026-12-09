# Recommendation engine — handoff

Everything another agent (Codex, OpenCode, a human) needs to pick this up.
Kept current at the end of every part. Log of decisions: `qa/RECS_LOG.md`.

## Status

| Part | Branch | Base | State |
| --- | --- | --- | --- |
| 1. What's Next fix | `murmur/recs-1-whats-next-fix` | `main` | Done, PR open |
| 2. Spotify playlist source | `murmur/recs-2-spotify-playlists` | recs-1 | Not started |
| 3. Claude agent + MCP | `murmur/recs-3-agent-and-mcp` | recs-2 | Not started |
| 4. Unified engine | `murmur/recs-4-unified-engine` | recs-3 | Not started |

Merge order: 1 → 2 → 3 → 4. Nothing is merged. No production database changes.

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
  `{ tracks[], sources_used[], empty: {code, message} | null, seed: {mix_segment, mashup, low_confidence, originals[]} }`.
  Request adds optional `widen: true` and `exclude_spotify_ids` (re-roll).
  `pool: "tracks_cache"` (Set Planner) still returns `{ tracks }` only.
- UI: `NextTrackSection` / `NextTrackCard` in `components/compatibility-card.tsx`.

## Env vars

| Var | Used for | Required |
| --- | --- | --- |
| `MOCK_APIS=1` | fixture providers | no |
| `LASTFM_API_KEY` | similar tracks/artists, genres | live |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_MARKET` | search, track metadata | live |
| `RAPIDAPI_KEY` | SoundNet BPM/key fallback | optional |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | `tracks_cache`, `next_track_cache` | live |

## Known issues / next steps

- `getBpmCompatibility` in `lib/camelot.ts` scores any ratio < 2.1 as half-time (see log). The engine uses `bpmGap` instead; the shared function still needs a fix.
- No live-source run yet: this VM has no API keys. To check the production pair live, POST to `/api/recommendations/next-track` with `track2` = DON'T BELIEVE IT's Spotify id, `camelot`, `bpm`, `name`, `artist`.
- `findNextTracksFromCache` in `lib/next-track-cache.ts` is no longer called by the route (the route ranks `providers.cachePool()` rows directly so mock mode works). Kept for the other agent's phases.
- When `murmur/phase-*` lands, `lib/recs/mock/providers.ts#isMockMode` can delegate to `lib/mock/env.ts`.
