# Cache builder — handoff

For whoever picks this up (Codex, OpenCode or another agent). Read `docs/CACHE_BUILDER.md` first for how the builder works, `qa/CACHE_ROUNDS.md` for what each round did, and `qa/CACHE_LOG.md` for the timeline.

## Where things stand (2026-12-10)

- **Goal:** about 10,000 high-confidence, DJ-relevant tracks in `tracks_cache` (60 % house / tech house / UKG / Afro house, 25 % neighbours, 15 % crowd-pleasers), and better recommendations because of them.
- **Done:** the builder (`scripts/cache-builder/`, Kdog128/MixInKey#116 on branch `murmur/cache-builder`, not to be merged by the builder agent), the quality-columns migration (Kdog128/MixInKey#112), and the GetSongBPM key-logging fix (merged on `main` as Kdog128/MixInKey#62; my duplicate Kdog128/MixInKey#64 was closed). Five dry-run rounds have **staged 1,969 tracks** (33.9 % high confidence under the strict rule, 0 duplicates). The panel went 40.2 → 85.1 (re-scored after review fixes), and rounds 3–5 were flat, so growth stopped per the stop rule (`qa/CACHE_ROUNDS.md`, round 5 notes and the re-score section).
- **Nothing has been written to production.** Every required env var except `ANTHROPIC_API_KEY` was missing, so every round was `--dry-run`, with no paid calls.

## Blockers (in order)

1. **Env vars missing** on the machine that runs the builder: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RAPIDAPI_KEY`, `GETSONGBPM_API_KEY`, `LASTFM_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`. Get them from the Vercel project's environment settings. Never print or commit them.
2. **Apply the migration** in Kdog128/MixInKey#112 (Supabase SQL editor). Until then `apply` writes only the app's columns, and confidence/sources/ISRC/canonical_id stay in the state file.
3. **The recs agent's fixes** (posted on Kdog128/MixInKey#101). Until `verify()` stops starving the What's Next cache step, a bigger cache barely changes What's Next. The fix is worth about +9.5 panel points on the current staged cache.

## The state file

`scripts/cache-builder/.state/state.json` (gitignored, about 3 MB) holds the 1,969 staged tracks, 2,837 frontier artists, 335 processed artists and the panel's recorded external answers. It lives on the VM that ran rounds 1–5. If you're on a fresh machine without it, nothing is lost that can't be rebuilt: run the rounds again (`--dry-run` or live) and they re-stage the same artists in the same order.

## Next steps

```bash
pnpm install && sudo apt-get install -y ffmpeg       # Essentia needs ffmpeg
pnpm cache:build status                              # confirms which env vars are still missing
pnpm cache:build apply                               # live: write staged rows, re-check onto existing rows, merge duplicates
pnpm cache:build round --rounds 3 --round-size 400   # live rounds: GetSongBPM, then SoundNet (≤1,000/day) re-check low rows
```

- The first live round re-checks the ~180 production rows once. It fixes half/double-time BPMs and gives each a confidence, and it merges the DON'T BELIEVE IT Spotify/iTunes pair. Check those in the round's log output.
- Watch `usage` in `pnpm cache:build status`. SoundNet stops at `CACHE_BUILDER_SOUNDNET_DAILY` (1,000) and AI research at `--budget` / `CACHE_BUILDER_AI_USD_DAILY` ($5) per UTC day. When a cap is hit, carry on the next day: the state file keeps per-day counters.
- After every round: add **Notes** under the round's section in `qa/CACHE_ROUNDS.md` (what changed, best and worst picks, next change), and a line in `qa/CACHE_LOG.md`. Post ranking problems on the recs agent's newest open PR, with the seed, the bad pick and why. Don't change `lib/recs/` ranking yourself.
- Run `scripts/cache-builder/audit.sql` in the Supabase SQL editor after live rounds. It should agree with the CLI's audit.

## Known limitations and ideas

- **Key agreement is low** between Essentia (30 s preview, `shaath`) and ReccoBeats: 38 % exact overall, 27 % for tech house and UKG, 10 % for bass house. High confidence needs GetSongBPM/SoundNet as a third opinion. If the cost allows, consider raising the SoundNet cap for core lanes only.
- **No 2026 releases keyless:** ReccoBeats' catalogue stops before 2026, so new tracks need Spotify search (credentials). The panel's two new-release seeds use Deezer ids.
- **Crowd-pleasers under target** (9 % vs 15 %): pop artists tagged "house" get filed as house. If it matters, count crowd quotas by the lane the artist was pulled for (already the case) and file their tracks as crowd.
- **Web research** (`apply.ts` → `researchSets`) runs only live. It's never been exercised against the real API from here.
- **Nightly runs:** the proposal is in `docs/CACHE_BUILDER.md` (Vercel Cron slices, or a GitHub Actions schedule, which is recommended). Neither is switched on.
- `/recs-lab` golden set: Kdog128/MixInKey#66 adds one. Once it's on `main`, score the panel against it too.
