# lib/festival — Festival Match

Phase 7b of the DJ set cycle (brief Phase 7 item 5; Ideas Backlog "Festival Match (my taste vs a festival lineup)"). The DJ pastes a lineup, or gives a festival page that Perplexity researches, and every act lands in **must-see**, **maybe** or **skip** with plain-English reasons and a confidence. The page is `/festival` (Tools), `components/festival/`.

| Module | What it does | Key exports |
| --- | --- | --- |
| `lineup.ts` | Pure. Free text → acts: lines, commas, semicolons, bullets, pipes, spaced slashes and dashes separate acts; b2b / b3b / vs / lower-case x split an act into the artists who play; "&" never splits (duos, "& Friends" — scoring tries the sides when the whole means nothing); day / date / stage headers become each act's day and stage; set times, bracketed notes, "live" / "DJ set" and filler ("Line-up", "+ many more", "TBA") are dropped; dedupe by folded name; at most 150 acts. | `parseLineup`, `parseAct`, `ampersandSides`, `MAX_ACTS`, `LineupAct` |
| `affinity.ts` | Pure. The DJ's own evidence per artist: listening (Spotify / Last.fm top artists: 3 / 2.5 / 2 by rank), 🔥/🧊 in Dig (0.6 × score), played sets from the perform logs (0.5 + 0.5 per set, ≤ 3), crowd taps (+1 / −1.5), review ratings (±0.5), never / always lists (∓/±1.5 + 0.5 per track, ≤ 3), favorites (0.5 each, ≤ 1.5); within ±6. | `artistAffinities`, `FestivalTaste`, `Affinity`, `Signal` |
| `match.ts` | Pure. Direct evidence + Last.fm similar artists the DJ knows (match × affinity × 0.35, ≤ +1.5, ≤ +1 with direct evidence, ≥ −1) + the artist's tags against the taste profile's style weights (0.75 × sum, −1.5 … +2). Must-see ≥ 2.5; skip ≤ −1, or no personal evidence and a known sound that scores ≤ 0; maybe otherwise — every artist nobody knows anything about is a low-confidence maybe. Confidence: 1 per kind of direct signal + 0.5 per similar artist (≤ 1) + 0.5 for a known sound; high ≥ 2.5, medium ≥ 1. | `festivalMatch`, `matchLineup`, `matchBasis`, `ActMatch`, `FestivalMatch`, `TIERS`, `TIER_COPY` |
| `research.ts` | Pure. Which festival URLs we research (http(s), public host, no credentials, not login-walled: Facebook, Instagram, Threads, X), the cache key, the one Perplexity search (public pages only, never log in) and reading its answer. | `checkFestivalUrl`, `festivalSearch`, `readFestivalAnswer`, `FESTIVAL_PROMPT_MARKER` |
| `store.ts` | Server. The DJ's data (missing tables read as empty), Last.fm facts (first 60 artists, 6 at a time, cached a day), festival lookups (URL cache → Dig caps → Perplexity → ledger row), the research status. | `loadFestivalTaste`, `artistFacts`, `factNames`, `lookupFestival`, `researchStatus` |
| `copy.ts` | Pure. Every error with its status and whether lookups are paused. | `FESTIVAL_ERRORS`, `FestivalError`, `ResearchStatus` |
| `client.ts` | Browser calls and the response types. | `fetchFestivalSetup`, `matchFestival`, `MatchResponse` |
| `examples.ts` | The "Try an example" lineup (mock mode uses `lib/mock/festival.ts`'s). | `FESTIVAL_EXAMPLE` |

## Routes

- `GET /api/festival` → `{ research: { paused, code, reason }, example }`.
- `POST /api/festival/match` `{ lineup }` or `{ url }` (exactly one; lineup ≤ 20,000 characters, URL ≤ 500) → `{ source, festival, lineup: { acts, truncated }, match: { must_see, maybe, skip }, basis, lastfm: { used, looked_up } }`. Errors `{ error, code, paused }`: 400 `bad_url`, 422 `empty_lineup` / `not_found`, 429 `cap_visitor` / `cap_global` / `rate_limited`, 502 `bad_response`, 503 `no_key` / `needs_migration`, 504 `provider_timeout`. Needs an `x-client-id`.

## Cost guardrails

A festival page lookup is one Perplexity search and counts against the Dig daily caps (`DIG_DAILY_CAP_PER_VISITOR`, `DIG_DAILY_CAP_GLOBAL`; `lib/dig/caps.ts` counts `festival_lookups` rows with `searches > 0` next to research runs). A succeeded lookup of the same page (normalized URL) is reused for any visitor for `DIG_CACHE_TTL_HOURS` without searching. No `PERPLEXITY_API_KEY`, a cap hit or the missing ledger table pause lookups with a clear message; pasting a lineup never spends anything and always works. Last.fm is free and read-only (our `lib/lastfm.ts`); without `LASTFM_API_KEY` the match uses only the DJ's own data.

## Database

Migration `supabase/migrations/20261209045000_festival_lookups.sql` (applies before the accounts migration, whose claim moves these rows too): the lookup ledger + URL cache (RLS on; visitors may read their own rows and write none — the server writes with the service key). Before it's applied, festival-page lookups answer `needs_migration` and pasting still works; every other source (taste, sets, lists) degrades to empty when its own tables are missing, so production without the cycle migrations still matches on favorites.
