# Cache builder

`scripts/cache-builder/` grows the shared track cache (`tracks_cache`) with DJ-relevant tracks for DJ KYN's genres, and checks after every round that recommendations got better. It's a resumable, idempotent CLI. Rounds go **add → audit → test recs → adjust**, logged in `qa/CACHE_ROUNDS.md` (numbers + notes) and `qa/CACHE_LOG.md` (timestamped steps). `qa/CACHE_HANDOFF.md` is the takeover guide.

## Run it

```bash
pnpm install                                  # needs ffmpeg on PATH for Essentia (apt-get install ffmpeg)
pnpm cache:build panel --init                 # once: resolve and freeze the 25-seed panel (panel.json is committed)
pnpm cache:build round --dry-run --round-size 400
pnpm cache:build round --rounds 3 --max-minutes 50 --genres "uk garage,afro house" --budget 5
pnpm cache:build audit                        # audit of the cache as it stands (staged rows over production)
pnpm cache:build panel                        # re-run the recommendation panel
pnpm cache:build apply                        # write staged rows to Supabase (live credentials only)
pnpm cache:build status                       # counts, today's paid usage, missing env vars
```

| Flag | Default | |
| --- | --- | --- |
| `--dry-run` | off | Stage everything in the state file. No Supabase writes, no paid calls (SoundNet, AI research). **Forced on while any required env var is missing.** |
| `--round-size N` | 300 | Tracks to add per round (the brief asks for 250–500). |
| `--rounds N` | 1 | Rounds to run back to back. |
| `--genres a,b` | all lanes | Restrict to lanes: `house`, `tech house`, `uk garage`, `afro house`, `melodic house`, `disco`, `amapiano`, `bass house`, `crowd`. |
| `--budget USD` | `CACHE_BUILDER_AI_USD_DAILY` (5) | AI/web-research dollars per UTC day. |
| `--max-minutes M` | 50 | Stop starting new artists after M minutes. The round resumes on the next run. |
| `--state PATH` | `scripts/cache-builder/.state/state.json` (or `CACHE_BUILDER_STATE`) | State file. Gitignored. |
| `--no-panel` | off | Skip the recommendation panel at the end of the round. |
| `--verbose` | off | Show the app modules' own logging. |

**Resumable and idempotent.** Everything lives in the state file: the artist frontier, scanned queries, staged tracks, rejections, per-day usage and one record per round. It's saved atomically after every artist. A stopped round (time limit, Ctrl-C, crash) resumes where it stopped. Processed artists are never redone. A staged track is written once (`written: true`). `apply` re-reads production and skips anything that's already there.

## What a round does

1. **Frontier.** Artists already in the cache come first, then artists from genre playlists and tags (per lane: Deezer public playlists, Last.fm `tag.getTopArtists` / `tag.getTopTracks` when keyed, Spotify public playlists when keyed), then similar artists of every artist that yielded tracks (Last.fm `artist.getSimilar`, or Deezer related artists without a key). Similar artists rank below artists seen in several playlists, because related-artist lists drift.
2. **Mix.** Per-lane quotas: 60 % core (house, tech house, UK garage, Afro house), 25 % neighbours (melodic/progressive, disco/nu-disco, amapiano, bass house), 15 % crowd-pleasers. Each bucket is split evenly across its lanes, and the lane furthest behind goes next. An artist's tracks are filed under the lane its genre tags point to (`laneFor`).
3. **Catalogue → candidates.** ReccoBeats gives the artist's Spotify catalogue with Spotify ids and ISRCs. It keeps only the artist's own records (lead artist, or remixer named in the title), drops anything failing the quality rules, groups versions of the same recording, keeps the canonical version, and takes the most popular `perArtist` songs (8 core, 6 neighbour, 4 crowd).
4. **Analysis.** The same provider order as `lib/audio-analysis.ts` (cache → ReccoBeats → GetSongBPM → SoundNet → MusicBrainz; Last.fm/MusicBrainz for genres; Deezer for the preview), plus **Essentia.js on the Deezer preview** (worker threads, ffmpeg decode, the browser worker's extractors with the `shaath` key profile). Free readings are always taken: ReccoBeats audio features, Deezer BPM, Essentia. Tie-breakers run in order only while the result is still low confidence: AcousticBrainz via MusicBrainz ISRC lookup (pre-2022 recordings), then GetSongBPM, then **SoundNet, the paid one, last**.
   It doesn't call `fetchTrackAudioAnalysis` directly. That function stops at the first provider with BPM + key, so there's never a second opinion to measure confidence with. It also fires SoundNet on every lookup, which would blow the 1,000/day cap, and it writes to `tracks_cache` itself, so `--dry-run` couldn't exist. The builder calls the same provider modules (`lib/getsongbpm.ts`, `lib/soundnet.ts`, `lib/lastfm.ts`, `lib/recs/spotify.ts`).
5. **Stage**, then (live only) **apply**: insert new rows, re-check results onto existing rows, merge duplicates, and run DJ-set web research for the round's most popular core tracks (`lib/recs/web-research.ts` → `dj_sets`, `recs_research_cache`; found sets' artists join the frontier).
6. **Audit** (`audit.ts`; the same queries for the live table are in `audit.sql`) and the **panel**, both appended to `qa/CACHE_ROUNDS.md`.

Re-checks: on the first live round every existing production row is re-analysed once, to give it a confidence and fix half/double-time BPMs. At the start of every round, low-confidence rows are re-checked whenever something new can be asked (a changed Essentia profile, GetSongBPM once keyed, SoundNet once live).

## Quality rules (`quality.ts`, `dedupe.ts`; tests next to them)

- **Real release:** rejects DJ-mix segments ("- Mixed", "(DJ Mix)" albums, megamixes), mashups ("A / B", "x … bootleg"), karaoke/tribute/"in the style of", covers, sped-up/slowed/nightcore, live recordings, acapellas, skits and interludes, under 90 s or over 12 min, and everything `isNonRelease` catches (radio shows, ASOT, stream uploads, `#123`, catalogue tags, `**`).
- **Canonical version:** original or extended mix first, then the plain title, then edits (`versionRank`). A radio edit is kept only when it's the only version.
- **No duplicates:** same ISRC, or same title with versions and feat. credits stripped plus a shared credited artist (remixes stay distinct). A merge keeps the best row (BPM/key, a Spotify id, high confidence, genres, artwork, canonical version), fills its gaps from the others, and sets `canonical_id` on them. **Rows are never deleted.** The cache pool (`getCachedTracksWithBpmAndKey`) skips rows with `canonical_id`.
- **BPM sense:** each reading is folded ×2/÷2 into the lane's range (house 115–135, tech house 118–134, UKG 126–142, Afro house 114–130, amapiano 105–120, disco 108–130…), else kept if it's a club tempo (100–150), else rejected (`bpm_out_of_range`). Crowd-pleasers keep their own tempo.
- **Confidence:** **high** when at least two distinct sources (Essentia counts as one) each give the agreed BPM (±1) *and* the agreed Camelot key — separate BPM and key majorities from different sources don't count; otherwise **low**, using the highest-priority reading (ReccoBeats > SoundNet > GetSongBPM > MusicBrainz > Essentia > Deezer).

## Budget, caps and rates (all from env)

| | Default | Env |
| --- | --- | --- |
| SoundNet (paid) calls per UTC day | 1000 | `CACHE_BUILDER_SOUNDNET_DAILY` |
| AI / web research USD per UTC day | 5 | `CACHE_BUILDER_AI_USD_DAILY` (or `--budget`) |
| Estimated cost per research run | $0.10 | `CACHE_BUILDER_RESEARCH_COST_USD` |
| Requests per second | Spotify 1, MusicBrainz 1, AcousticBrainz 1, GetSongBPM 2, SoundNet 2, Last.fm 4, ReccoBeats 4, Deezer 8 | `CACHE_BUILDER_RATE_<SOURCE>` |
| Essentia workers | 6 | `CACHE_BUILDER_ESSENTIA_WORKERS` |
| Essentia key profile | `shaath` | `CACHE_BUILDER_ESSENTIA_PROFILE` |
| Catalogue pages per artist (50 tracks each) | 6 | `CACHE_BUILDER_CATALOG_PAGES` |

Every paid call is logged in the state file (`usage.paid`: time, source, estimated USD, what). When a cap is hit, that source stops for the rest of the UTC day and the free sources carry on. 429/503 responses back off with `Retry-After`.

## Env vars

Required for live runs: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RAPIDAPI_KEY` (SoundNet), `GETSONGBPM_API_KEY`, `LASTFM_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`. If any is missing, the CLI says which and runs `--dry-run`. AI research uses the app's own config: `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY`, plus `RECS_RESEARCH_*`. `PERPLEXITY_API_KEY` is optional and unused, because the existing research code runs on Claude. Values are never printed.

Without Supabase credentials the builder can't read production, so dedupe against production happens when `apply` runs. Keyless, ReccoBeats has no 2026 releases, so brand-new tracks can't get Spotify ids until Spotify credentials are set.

## Safety

`db.ts` writes only through `table()`, which refuses anything but `tracks_cache`, `dj_sets`, `recs_research_cache`, `playlist_scan_cache`, `bridge_cache` and `next_track_cache`. There is no delete anywhere. New rows are inserted with `ignoreDuplicates`, so a row the app wrote meanwhile is never overwritten. On existing rows, BPM/key change only on a high-confidence reading that disagrees, and every such change is logged. Other fields are only filled in when empty. Quality columns (`20261210060000_tracks_cache_quality.sql`) are written only once the migration is applied.

## The recommendation panel (`panel.ts`, `panel.json`)

25 fixed seeds: DON'T BELIEVE IT, the Edge Of The World → Witch Doctor / U Won't C Me mashup pair, 20 well-known house, UK garage and Afro house tracks, neighbours and a crowd-pleaser, and two 2026 releases. Each seed has a curated genre. What's Next runs the real engine (`recommendNextTracks`), and Bridge runs the real path search (`findBridgePath`, to a fixed seed whose key clashes but sits 2–4 steps away), both over the cache as it would be after the round. External answers are recorded on first use (`panelMemo`) and replayed, so score changes come from the cache. Without Last.fm/Spotify keys the panel uses keyless stand-ins (Deezer related artists and top tracks, Deezer playlists, ReccoBeats search).

Scoring per pick, one point each: genre fits the seed (`styleMatch` ≥ 0.45, using the seed's curated genre, its artist tags and its similar artists), clean title, not the seed/pair or a song inside it, first track by its artist, key compatible and BPM within 8 % of the previous track. Seed score = 0.6 × What's Next points/15 + 0.4 × Bridge (0 without a complete path). Panel = mean × 100. No `/recs-lab` golden set is on `main` yet (Kdog128/MixInKey#66 adds one); when it lands, score against it too.

## Nightly schedule (proposal, not switched on)

**Vercel Cron.** Add a route `app/api/cron/cache-builder/route.ts` (`maxDuration` 300 on Pro, 60 on Hobby) that runs one **slice** per call: take the next 2–3 artists from the frontier, stage and write their tracks, save state, and stop at 45 s. In `vercel.json`:

```json
{ "crons": [{ "path": "/api/cron/cache-builder", "schedule": "*/10 2-6 * * *" }] }
```

That's 30 calls per night (02:00–06:59 UTC), about 400–600 tracks, which is one round. A 07:00 call (`"0 7 * * *"`, `?finish=1`) runs the audit and panel and stores the round report in `recs_research_cache` (`kind = 'cache_builder_report'`). Someone (or the CLI's `report` step) copies it into `qa/CACHE_ROUNDS.md`. The route checks `Authorization: Bearer $CRON_SECRET` (Vercel sets it on cron calls) and refuses anything else.

- **Same caps:** the route reads the same `CACHE_BUILDER_*` env vars. Per-day counters move from the state file to a `recs_research_cache` row (`kind = 'cache_builder_state'`, one per UTC day), so concurrent or retried calls share them. The frontier and staged rows move to rows of the same kind. No new table, and only the allowed cache tables are touched.
- **Essentia:** Vercel functions have no ffmpeg. Either decode the MP3 preview in WASM (adds a dependency), or skip Essentia on Vercel and rely on GetSongBPM + SoundNet for the second opinion (costs more SoundNet calls; the 1,000/day cap still holds).
- **Alternative that keeps the CLI as is:** a GitHub Actions schedule (`on: schedule: cron: "0 2 * * *"`) running `pnpm cache:build round --rounds 1 --max-minutes 50` on Ubuntu (ffmpeg preinstalled), with the env vars as repository secrets and the state file restored and saved with `actions/cache`. No code changes, and full Essentia. Recommended unless everything has to stay on Vercel.

To switch either one on: add the route or the workflow, set the secrets, and in the Vercel case add the `crons` entry to `vercel.json`.

## Files

| File | |
| --- | --- |
| `cli.ts` | Commands, flags, env check, round reports. |
| `build.ts` | A round: frontier, lane quotas, catalogue → candidates, analysis, re-checks. |
| `sources.ts` | ReccoBeats, Deezer, MusicBrainz/AcousticBrainz, Last.fm, Spotify, GetSongBPM, SoundNet. |
| `quality.ts` | Release rules, canonical version, BPM folding, confidence consensus. |
| `dedupe.ts` | Same-recording matching, duplicate groups, merge plans. |
| `essentia.ts`, `essentia-worker.mjs` | Essentia.js worker pool on Deezer previews. |
| `state.ts` | State file, per-day caps, paid-call log. |
| `db.ts`, `apply.ts` | Guarded Supabase access; live writes, merges, research. |
| `audit.ts`, `audit.sql` | Round audit (local and live SQL). |
| `panel.ts`, `panel.json` | The 25-seed panel and its scoring. |
| `lanes.ts` | Genre lanes, BPM ranges, discovery queries, the 60/25/15 mix. |
| `register.mjs`, `resolve.mjs` | Lets `node` run the repo's TypeScript (`@/` alias, transpile with the repo's `typescript`). |
