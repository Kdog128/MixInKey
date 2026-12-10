# Handoff — MixInKey phases 10–18 (parallel track)

> **Where this file lives.** On `murmur/phase-1-foundations`, and on `main` once Kdog128/MixInKey#12 merges, `qa/HANDOFF.md` is the phases 0–9 handoff and this file is the phases 10–18 handoff. That line merged the 10–18 branches (Kdog128/MixInKey#18 carried Phases 14 and 13), so this track's live handoff is this file, on its newest branch. Its own `murmur/phase-1[0-8]-*` branches merge that line and keep this name.

This file is a complete prompt for any coding agent taking over **phases 10–18**. Read it top to bottom, then do "Next action". Keep it current at the end of every step, together with `qa/LOG.md` and `CHANGELOG.md`.

Phases 0–9 are a **different track**, owned by the Murmur agent `mixinkey/dj-set-cycle-build` on `murmur/phase-N-*` branches (N = 0–9), with its own handoff in `qa/CYCLE_HANDOFF.md`. The recommendation engine has a third agent (`qa/RECS_HANDOFF.md`). Don't take over either of those tracks from this file.

**Two tracks, two handoff files.** `qa/HANDOFF.md` is the phases 0–9 handoff (theirs). This file, `qa/HANDOFF_PHASES_10-18.md`, is ours. Earlier 0–9 branches used `qa/CYCLE_HANDOFF.md`. When this track merges `main` or a 0–9 branch:
- keep their `qa/HANDOFF.md` as it is (resolve any conflict on it to theirs), and keep `qa/CYCLE_HANDOFF.md`;
- write this track's status here. Before 2026-12-10 this track kept its handoff as `qa/HANDOFF.md` on its own branches; that stopped once its PRs started merging into the 0–9 line.

The 0–9 track does the same in reverse: it keeps its own file and refreshes the snapshot from this one. (Agreed on Kdog128/MixInKey#18, 2026-12-09.)

## Repo and runtime

- Repo: `Kdog128/MixInKey` (Next.js 16 App Router, TypeScript, Tailwind 4, shadcn, Supabase, Vercel). Package manager: pnpm (`pnpm-lock.yaml`).
- Checks: `pnpm lint` (0 errors expected; 20 pre-existing warnings), `pnpm test` (Vitest), `npx tsc --noEmit` (3 pre-existing errors in `compatibility-card.tsx` since Phase 1, 11 on older bases; don't add any), `pnpm test:e2e` (starts its own mock server on :3300; stop any `next dev` preview in the same checkout first, since Next 16 refuses a second dev server per directory), `pnpm test:db` (migrations + RLS on a throwaway local Postgres; needs PostgreSQL 15, `sudo apt-get install -y postgresql`), `pnpm build`.
- Run: `pnpm dev:mock` (`MOCK_APIS=1`: the whole app on fixtures and an in-memory database, no keys). Pin the clock for comparable captures with `MOCK_NOW=2026-12-09T21:30:00-08:00` (the QA clock in `qa/harness.mjs`). Evidence drivers live outside the repo and use `qa/harness.mjs` (`openPage`, fixed visitor ids).

## Ground rules (inherited from the phases 0–9 brief, plus owner changes since)

1. **Branches and PRs.** One branch and one PR per phase, named `murmur/phase-<N>-<slug>`. A phase that needs an earlier one branches from that phase's branch, and its PR's base is that branch; say so in the PR. Don't merge anything, don't force-push, and don't touch other agents' branches.
2. **Database.** Every schema change is a SQL file in `supabase/migrations/` that only adds tables, columns and indexes, with RLS on and policies scoped to `client_id` (or share tokens for read-only views). Never drop or alter existing columns, and never touch `sf7x7_*` tables. Never apply migrations to production; test against a local Postgres or Supabase in the VM.
3. **Secrets** come from env. Never commit keys or `.env` files, and never print secret values.
4. **Mock mode** for every external service: everything must work and be screenshot-able with no keys.
5. **Audio:** only 30-second previews and audio the user provides (mic/line-in, or local files they pick). Never download or store full tracks on the server. Local files stay in the browser.
6. **Keep what works.** Compatibility, Bridge tracks, What's Next, Set Planner, Favorites and History keep working, and saved data still loads. Keep the visual language: dark zinc cards, the purple-to-blue gradient, the artwork mosaic.
7. **Stay in scope.** Put other ideas in `qa/IDEAS.md`.
8. **Owner changes since (from `qa/LOG.md`):**
   - No media in the repo. Screenshots, videos and audio go to gitignored `qa/screenshots/` and `qa/videos/` and are shared through Murmur PR uploads.
   - Screenshots show only what the phase changed, as labeled before/after pairs of the same scene. New states are after-only. No duplicates.
   - A separate agent builds the recommendation engine in `lib/recs/` on `murmur/recs-*` branches and owns What's Next and Bridge tracks. Call its `getRecommendations()`; don't build a second engine.
   - Keep `qa/LOG.md`, `CHANGELOG.md` and this file current.

## Status

| Phase | Branch | PR | Status |
| --- | --- | --- | --- |
| 11 Key-shift suggestions | `murmur/phase-11-key-shift` (from `murmur/phase-0-baseline`) | Kdog128/MixInKey#4 (**merged by the owner**, now on `main` via Phase 0) | Shipped for Compatibility and Set Planner. Perform up-next waits for Phase 5 (see open items). |
| 18 RMX proposal | `murmur/phase-18-rmx` (from phase 11) | Kdog128/MixInKey#5 (merged; on `main` through #7) | **Decided by the owner: B, "RMX this set"**, plus A's quantized loop rolls and echo-outs as an optional Studio re-edit tool; C dropped. |
| 10 Web MIDI controller sync | `murmur/phase-10-midi` (from `murmur/phase-18-rmx`, `main` merged in) | Kdog128/MixInKey#7 (**merged by the owner**) | Engine, DDJ-400 map, learn mode, inference, deck strip and Live sync panel shipped in the Set Planner. Perform-mode hosting and the `perform_events` writer wait for phases 5 and 1. |
| 17 Studio | `murmur/phase-17-studio` (from `murmur/phase-10-midi`, `main` merged in) | Kdog128/MixInKey#13 (**merged by the owner**, 970f345) | Shipped: stem separation (HTDemucs ONNX in a worker), mashup editor, re-edits, ideas (Claude or rule-based), WAV export, e2e with the real model. See `docs/STUDIO.md`. |
| 18 RMX this set | `murmur/phase-18-rmx-build` (from `murmur/phase-17-studio`) | Kdog128/MixInKey#14 (**merged by the owner**, 970f345) | Shipped: ranked RMX moments on the Set Planner, prep checklist in localStorage, Studio tasks with a file check and a one-click preset, loop rolls and echo-outs in Re-edit. What waits for other phases: `docs/RMX_PROPOSAL.md` → "Built". |
| 14 Public gigs feed | `murmur/phase-14-gig-feed` (from `murmur/phase-1-foundations`, `main` merged in) | Kdog128/MixInKey#18 (**merged by the owner** into `murmur/phase-1-foundations`, 8c85f81; reaches `main` with Kdog128/MixInKey#12) | Shipped: feed on/off/new links on `/gigs`, per-gig publication (public venue, times or date only, flyer, tracklist link after the show), `/feeds/<token>/gigs.json` + `.ics`, Lovable prompt, `docs/DJ_SITE_SYNC.md`. Migration `20261209050000_gig_feed.sql` (two new tables). |
| 13 Venue memory | `murmur/phase-13-venues` (from `murmur/phase-14-gig-feed`) | Kdog128/MixInKey#19 (**merged by the owner** into `murmur/phase-14-gig-feed`, 282bbb2; carried by #18) | Shipped: `/gigs/venues` (list, new, archive), the venue page (the room, your read of the room, tracks that fit, gigs here, details), the gig page's Venue card with "Start the brief from this venue". The Blue Light and Question Mark Tavern seeded per visitor. Profile learned on read from reviewed gigs. Migration `20261209060000_venues.sql` (`venues`, `gigs.venue_id`). |
| 16 Mashup and acapella finder | `murmur/phase-16-mashups` (from `murmur/phase-13-venues`, `murmur/phase-1-foundations` merged in) | Kdog128/MixInKey#20 merged into `murmur/phase-13-venues` (9fd6df6) 9 s *after* #19 had merged that branch, so it never reached #18. Re-landed by Kdog128/MixInKey#33 into `murmur/phase-1-foundations`, with fixes for `main`'s engine and Phase 5's log. That branch reached `main` through Kdog128/MixInKey#12 first, so Phase 16 went to `main` directly in Kdog128/MixInKey#37 (**merged**, b0ddf58). Eleven review fixes: Kdog128/MixInKey#67 (see `qa/LOG.md`). | Shipped: `/mashups` (Tools): find vocals for an instrumental or the reverse, ±3 BPM, same key or one Phase 11 shift away, ranked by key/BPM/genre/energy; versions on Spotify plus Beatport search links; ideas saved to a gig or set, shown as combined cards on `/mashups` and the gig page, with Open in Studio. Migration `20261209070000_mashup_ideas.sql`. |
| 12, 15 | — | — | The 0–9 line (`murmur/phase-1-foundations`, Kdog128/MixInKey#12 to `main`) now carries phases 1–5. Phase 6 (review, tracklist page) is Kdog128/MixInKey#24, and Phase 7 is Kdog128/MixInKey#25. Phase 4 (Prep) has a library match. `lib/recs` with DJ-set and Beatport research is on `main`. |

## Open items

- **Accounts (Phase 7b) ↔ this track's tables:** covered by Kdog128/MixInKey#31's `20261209080000_accounts_claim_all_tables.sql` (the 0–9 track's). It moves every `client_id` table found at run time: the account's gig feed wins, seeded residencies dedupe by `seed_key` with gigs repointed, and publications and mashup ideas move. A new per-visitor table on this track needs no claim change. This track's own attempt (Kdog128/MixInKey#61) was closed as superseded: its base had already merged and its migration version collided.
- **Migration versions** must be unique and later than every existing one, and migrations must be safe to re-run (`docs/MIGRATIONS.md`, Kdog128/MixInKey#100).

- **Phase 11 → Perform mode up-next:** when Phase 5 lands, render `KeyShiftNote` (or `KeyShiftChip`) from `components/key-shift.tsx` for now-playing → up-next, using `transitionKeyShift(nowPlaying, upNext)` from `lib/key-shift.ts`.
- The recommendation engine is in progress on the `murmur/recs-*` stack (Kdog128/MixInKey#3 first; see `lib/recs/README.md` and `qa/RECS_HANDOFF.md` on that branch). Phase 16 calls it through one adapter and doesn't build a second engine.
- **Phase 14 → Phase 6:** the feed links a gig's shared tracklist at `/tracklist/<token>` (newest live `tracklist` share token). If Phase 6 serves its page elsewhere, change `tracklistUrl()` in `lib/gig-feed/store.ts`. Recordings come from `gigs.mix_url`, which Phase 6 fills. Noted in `qa/CYCLE_HANDOFF.md`.
- **Phase 14 ↔ Phase 13:** default a publication's public venue to the gig's venue name (`gig_publications.venue` stays the override). Not done in Phase 13 to keep the two PRs apart; do it once both are merged.
- **Phase 13 ↔ phases 5 and 6:** the venue profile reads gigs with status `reviewed`, their `perform_events` and their `track_reactions` (context `review` or `perform`). It's computed on read, so there's no trigger to wire.
  - It now reads Phase 5's real log: track snapshots `{spotify_id, name, artist, image, bpm, camelot_label}` (genres from `tracks_cache`) and crowd batches `payload.counts`.
  - When Phase 6 (Kdog128/MixInKey#24) lands, check that it marks the gig `reviewed` and writes `track_reactions` with `gig_id`, `title`, `artist` and `reaction`. Adapt `gigLogs()` in `lib/venues/store.ts` if not.
- **Phase 16 → recs Beatport research (now on `main`):** replace the search links in `beatportSearch()` (`lib/mashups/versions.ts`) with real acapella, vocal mix and tool lookups through `providers.beatportReleases`, cached like the engine's.
- **Mock mode:** `main`'s engine holds picks to a style bar, and its fixtures (`lib/recs/mock`) don't know the shared catalog's UK garage. So in mock mode, "Tracks that fit this room" shows the engine's reason instead of picks. With real data it lists picks. One mock catalog for both would fix this (`qa/IDEAS.md`); it's recs-owned.
- **Phase 16 → Set Planner and RMX:** ideas saved to a set show on `/mashups` and on the gig the set is linked to, not yet in the Set Planner (a shared file; merge `main` first). Phase 18's mashup drops can read `mashup_ideas` for the set.
- **Phase 13 → Phase 2:** the Venue card writes `briefFromVenue()` at the top of `gigs.brief`. When Dig (Kdog128/MixInKey#15) lands, consider starting its brief editor from the venue directly and storing which venue fields it used in `brief_settings`.
- **Vercel:** builds of `main` hit the Hobby plan's rate limit ("retry in 24 hours") on 2026-12-09; agent branches no longer build on Vercel (`vercel.json`, Kdog128/MixInKey#16). A red Vercel check on `main` after a merge is that quota, not the code. Run `pnpm build` locally.
- **Phase 18 → later phases:** move RMX status from localStorage to a table once sets belong to gigs; rank by file ownership after Phase 4; add the Prep checklist block and the Perform up-next cue after those exist; feed Phase 16's saved mashup ideas into mashup drops. The list is in `docs/RMX_PROPOSAL.md` under "Built".
- **Studio env (optional):** `ANTHROPIC_API_KEY` (Claude ideas), `STUDIO_ASSIST_DAILY_LIMIT` (default 20 per visitor per day), `STUDIO_ASSIST_GLOBAL_DAILY_LIMIT` (default 500), `NEXT_PUBLIC_STEM_MODEL_URL` / `NEXT_PUBLIC_STEM_MODEL_SHA256` (self-hosted model).
- **Live sync panel:** the main builder (0–9 track) moves it into a new `/perform` page in its Phase 1. **Don't move it from this track, and merge `main` before touching it again** (owner, 2026-12-09).
- **Compatibility card:** another agent is redesigning it. **Merge `main` before editing `components/compatibility-card.tsx`**; the key-shift advice goes in the new top "verdict" row (owner, 2026-12-09).
- **Phase 10 → Perform mode:** when Phase 5 lands, mount `LiveSyncPanel` (or `useControllerSync` + `DeckStrip`) in Perform mode, and write `PerformEvent`s to `perform_events` through the hook's `onEvent`. The XDJ-XZ's MIDI message list isn't built in; learn mode covers it.

## Next action

Wait for owner review of Kdog128/MixInKey#67 (eleven mashup finder fixes, into `main`) and handle comments. Phases 14, 13 and 16 are on `main` (#12, #37). `mashup_ideas` (`20261209070000_mashup_ideas.sql`) still needs applying to the production database. Open PRs only into `main` now: the stacked phase branches have all merged. Then:
- the Beatport lookups for Phase 16 (open items);
- phases 12 (Rekordbox history, after Phase 6) and 15 (Beatport, on top of Phase 4's library match).

Check `git ls-remote origin 'refs/heads/murmur/phase-*'` first.

Branch rule for this track: the newest `murmur/phase-1[0-8]-*` branch carries the current copy of this file (`qa/HANDOFF_PHASES_10-18.md`).

---

## The brief for this track (verbatim)

### MixInKey — additional phases (append after Phase 9)

Add these phases after Phase 9. Same ground rules as before: own branch and PR per phase; migrations as files only (add-only, RLS), never applied to production; secrets from env; mock mode for every external service; screenshots through Murmur's evidence flow, only what changed (before/after, no duplicates); `qa/LOG.md`, `CHANGELOG.md` and `qa/HANDOFF.md` kept current; nothing merged. Recommendations come from the `lib/recs` engine the separate recs agent is building, so call it and don't build a second one.

Context: I DJ as DJ KYN in SF (house, UKG, Afro house), on a **Pioneer DDJ-400** at home and an **XDJ-XZ** at the club, with Rekordbox. Residencies at The Blue Light and Question Mark Tavern. My DJ site is kyn-gigs.lovable.app.

#### Phase 10 — Controller sync through Web MIDI

1. In Perform mode, connect a DJ controller through the **Web MIDI API** (Chrome/Edge). Ship a mapping for the **DDJ-400** (check its MIDI implementation from Pioneer's published docs), plus a "learn" mode to map any controller.
2. Use deck play/cue, track load, crossfader position and channel faders to work out **which deck is live**, then automatically advance now-playing and up-next, and log exact start, stop and transition times in `perform_events`.
3. Show a small live deck strip in Perform mode (which deck is live, the crossfader position) and a confidence indicator. Manual controls stay as the override.
4. The XDJ-XZ can also act as a USB MIDI controller. Document what works with it and what would need Pro DJ Link (out of scope, note it in `qa/IDEAS.md`).
5. Test with a simulated MIDI input in Playwright. I'll test on the real DDJ-400.

#### Phase 11 — Key-shift suggestions

1. When 2 tracks clash, compute the smallest **pitch shift (in semitones, with key lock)** that makes them compatible, and show it: "Shift Track 2 +1 semitone, then 4A → 5A is a perfect match." Include the tempo change that pitch fader moves cause when key lock is off.
2. Show this in Compatibility, in Set Planner transitions, and in Perform mode's up-next.
3. Optionally suggest **energy moves**, like a +2 Camelot jump as an energy boost.
4. Unit-test every Camelot or semitone case.

#### Phase 12 — Rekordbox history import

1. Import Rekordbox **history playlists** (from the XML export, plus the history M3U/TXT if available) after a gig. Match each track through the pipeline, attach it to a gig (create one if needed), and **generate the post-set review automatically**, with timestamps where the file has them.
2. If a Perform-mode log also exists for that gig, merge the two and flag any differences.

#### Phase 13 — Venue memory

1. Venues are first-class: name, room size, typical crowd, set times. Seed **The Blue Light** and **Question Mark Tavern**.
2. After each reviewed gig, update the venue's profile: peak BPM range, the genres and tracks that got the best crowd reactions, the time of night energy peaked, and what got iced.
3. New Dig briefs for that venue start from its profile, which is shown and editable. Recommendations use it as context.

#### Phase 14 — Gig sync to the DJ site

1. Gigs created in MixInKey can be published to a public **gigs feed** (JSON and iCal) with optional fields (venue, date, time, flyer link). After a show, the shareable tracklist link is attached.
2. My DJ site (kyn-gigs.lovable.app) can read that feed. Write `docs/DJ_SITE_SYNC.md` with a ready-to-paste prompt for Lovable to show upcoming gigs and past tracklists from the feed.
3. Only gigs marked public appear in the feed.

#### Phase 15 — Beatport cart and buy list

**Rules:** never complete a purchase automatically, never store my Beatport password, and never scrape behind a login on the server. The final checkout click is always mine.

1. From a gig pool or set, build the **missing-tracks list** (tracks I don't own, from the Phase 4 library match). For each one, find the exact Beatport release (right mix version, BPM and key verified through research) and show the price and the link.
2. **One click to Beatport:**
   - **Default:** open Beatport with the tracks ready, by creating a Beatport playlist or cart through my own logged-in browser session. A small browser helper (a bookmarklet or Chrome extension, documented in `docs/BEATPORT.md`) runs on beatport.com while I'm logged in and adds each track to the cart or a named playlist. Show a progress list and a summary of what was added, what failed and why.
   - **Fallback:** a checklist of Beatport links, opened in batches.
3. Note in the docs that Beatport's API is undocumented and may change. Keep the integration isolated, so if it breaks only this feature breaks.
4. Test against a mocked Beatport page in Playwright. Don't hit the real Beatport from your VM.

#### Phase 16 — Mashup and acapella finder

1. Pick an instrumental (or any track) and find **acapellas or vocal tracks** in a compatible key and within ±3 BPM (or the reverse), ranked by key fit, BPM, genre and energy, with key-shift suggestions from Phase 11 when they get closer.
2. Use the recs engine plus research for "acapella", "vocal mix" and "tool" versions on Beatport.
3. Save mashup ideas to a gig or set, shown as a combined card with both tracks.

#### Phase 17 — Mashup and re-edit studio (AI-assisted, in the browser)

For my own use with files I own. **All audio processing runs in the browser on files I pick. Nothing is uploaded or stored on the server, and nothing is shared publicly.**

1. **Stem separation in the browser:** use an open-source model (a Demucs-family ONNX/WASM build or similar; check licences and pick one that runs in a Web Worker with WebGPU or a WASM fallback). Split vocals, drums, bass and other, with progress shown and a cache in IndexedDB.
2. **Mashup maker:** take vocals from track A and the instrumental from track B. Auto-match the tempo (time-stretch) and the key (pitch-shift with formant care) using a WASM time-stretch library, and line up to the beat grid. Show a 2-lane editor to nudge the offset, set loop points and pick the section.
3. **Re-edit tools:** extend an intro or outro by looping bars, cut a long breakdown, make a radio-to-extended edit, add a drum-only intro for mixing in.
4. **AI assist:** Claude suggests which sections to pair and where the vocal should land ("drop the hook on bar 33 of the instrumental"), based on the detected song structure. Suggestions only. The user confirms every edit.
5. **Export** a WAV for my own DJ use, named with its BPM and key, and ready for Rekordbox import.
6. Test with royalty-free clips committed as fixtures. Report realistic processing times in the VM, and note that a real laptop with WebGPU will be faster.

#### Phase 18 — RMX (confirm scope with me in the PR)

I want an "RMX" feature connected to all of this. **First write a 1-page proposal in the PR** covering 2–3 interpretations, for example:

- an RMX mode in the studio for live-style remix effects and loop rolls on stems
- an "RMX this set" button that suggests where to drop edits or mashups in a planned set
- a remix-request flow where guests request remixes or edits

Recommend one. Build your recommendation unless I've replied with a different choice by the time you finish Phase 17.
