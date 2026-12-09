# MixInKey — Long-running build: the full DJ set cycle (requester brief, verbatim)

You're working on **Kdog128/MixInKey**, a harmonic mix-planning web app for DJs, live at mixinkey.vercel.app. It runs on Next.js 16 (App Router, TypeScript, Tailwind 4, shadcn), Supabase and Vercel. Read `README.md`, `app/`, `lib/` and `components/` before you change anything.

What it does today:
- **Compatibility:** scores 2 tracks on Camelot key and BPM, with a Camelot wheel visual.
- **Bridge tracks:** when 2 keys don't mix, suggests 1–2 tracks to mix between them. Includes dice re-roll and per-card lock, cached in `bridge_cache`.
- **Set Planner:** drag-and-drop setlist with mix badges and an Energy Arc chart.
- **What's Next:** recommends the next track for a set.
- **Favorites, Recommendations and History pages.**
- **BPM/key pipeline:** ReccoBeats → GetSongBPM → SoundNet → MusicBrainz, then Last.fm for genres and Deezer for 30-second previews, with Essentia.js (WASM, Web Worker) as a fallback that analyses the preview audio. Hits and misses are cached in `tracks_cache`.
- **Per-visitor data:** history, setlists and favorites are scoped by an anonymous `client_id` (`lib/visitor-id.ts`). There are no accounts.

**The goal of this run:** turn MixInKey into a complete, end-to-end DJ tool that covers the whole life of a set:

> **Dig → Plan → Prep → Play → Review**
> Brief a gig and get a researched track pool → shape it into a set → get it ready for the decks → perform it with a live visualizer → review what actually happened, which feeds back into the next dig.

This means rebuilding **Krate** inside MixInKey (it's a separate app I built in Perplexity Computer; see below), adding a **Perform mode with a live visualizer**, and building **every item on the backlog** listed below.

This is a deliberately long, deep task. Work through every phase in order without stopping to ask me questions. If something blocks you, log it, pick the most reasonable path, and keep going. I care more about depth, screenshots and honest notes than about speed.

---

## Krate: what it is and how to use the reference

Krate is my gig-research app, live at krate.pplx.app. A **compiled build** of it is attached (or at `reference/krate/`). It's only the built frontend: `index.html`, one minified JS bundle and one CSS file. **There's no server code in it.** The research engine and the `/api/*` routes aren't included. Use the bundle to study the UI flow, copy and states: unminify it, grep the strings, and serve it statically to take screenshots if that helps. Then **rebuild the features natively in MixInKey's codebase**, using its design system, components and data pipeline. Don't paste in minified code, and don't add Vite or a second app.

(Orchestrator note: the bundle is extracted at `/home/murmur/krate-ref/` — `index.html`, `assets/index-3YwK-Cje.js`, `assets/index-B5vm3bmN.css`. It is NOT committed to the repo.)

What Krate does (this list comes from the bundle, so treat it as the spec):

- **Gig brief.** The user describes a gig in plain English ("Describe the night": room, crowd, vibe, tracks they already want). Optional: a gig name, genre/style chips, and examples (Halloween, Fourth of July, rooftop/day party).
- **Live research.** "Three parallel web searches, then every candidate is checked against Beatport and friends for BPM and key." It takes about 1–3 minutes. Tracks **stream in as they're verified**, and a research log shows progress. Each track has its **BPM/key confidence and sources**. The research keeps running on the server if the tab drops ("Your gig is safe; research keeps running on the server"). It uses a Perplexity API key on the server.
- **Pool of 50.** "Krate digs the 50." The pool always stays at 50. Sort options: current order, by BPM (low to high), by energy (warm-up to peak), around the Camelot wheel. There's a 30-second preview per track and optional transition badges.
- **Bench and reactions.** A bench holds replacement candidates ranked by your reactions. Reactions on a track:
  - 🔥 Keep + find more like this
  - 🧊 Remove + find less like this
  - Skip: remove, no effect on curation
  - Keep, no effect on curation

  Removed tracks are replaced from the bench, which refills automatically. Some picks are **wildcards**, labelled "Deliberately outside your usual taste, still fits the brief."
- **Taste profile.** A 10-question gut-check quiz: How do you build a night (slow burn / long arc vs bangers from minute one)? Peak-time weapon of choice? Throwback era? Vocals? Hip-hop/R&B edits? Pop remixes and Top 40 bootlegs? Latin, reggaeton and Afro house? Disco, funk and nu-disco? Bass music moments? Crowd-pleasers vs underground? It can be retaken any time. A "What Krate knows about you" page shows what it learned from your reactions, with a reset button.
- **Exports.** CSV with all fields, a buy list (Beatport links), and **Rekordbox XML** with settings for library path and filename pattern.
- **Gig list.** All past gigs and their pools.
- **Share.** Read-only share links for a pool.
- **Backup and restore.** Restore from a file, with a rotatable backup token. *(Krate also had a PIN lock. MixInKey is a public, visitor-scoped app, so **don't** build the PIN. Use the existing `client_id` scoping and read-only share tokens instead.)*

**The big upgrade over Krate:** every track Krate finds has to go through **MixInKey's own BPM/key pipeline** (providers → cache → Essentia), so pool tracks get cross-checked numbers, previews, artwork and Camelot data. That lets them flow straight into Compatibility, Bridge tracks and the Set Planner.

---

## Who it's for

I DJ house, UK garage and Afro house as DJ KYN in San Francisco. My workflow is: **Spotify (discover) → Soundiiz → Beatport (buy) → Rekordbox (analyze/practice) → USB → Club**. At home I use a **Pioneer DDJ-400** with Rekordbox, and at the club an **XDJ-XZ** (USB, or a laptop if needed). I also get tracks from SoundCloud, Hypeddit and local files. Every feature should fit that workflow. Exports should work in Rekordbox and on a USB stick going into an XDJ-XZ.

**Dead ends, don't revisit:** AudD, Tunebat (Cloudflare blocks it), AcousticBrainz (shut down), Spotify `/audio-features` and `/recommendations` (deprecated for third-party apps).

---

## The full roadmap (all of this ships in this run)

This list comes from my Notion workspace: the Product Spec, Ideas Backlog, Build Log next steps, Bug Log and project context notes. **Build every item.** Where an item depends on something outside your control (real OAuth credentials, a platform with no public API), build the best honest version, mark it in the coverage file, and explain the limit.

Keep a **coverage file**, `qa/ROADMAP_COVERAGE.md`: one row per item below, with columns for phase, PR, status (shipped / partial / blocked) and notes. Update it at the end of every phase. No item gets dropped silently.

### From the Product Spec (the original 5-stage vision)

- **Stage 1 — Compatibility:**
  - show energy and danceability next to BPM and key wherever the data exists
  - a **popularity slider (underground ←→ mainstream)** that filters search, recommendations, bridges and Dig research
  - recently played tracks fill in automatically when you click into search
- **Stage 2 — Set Planner:** **seed one track and the app asks vibe questions** using buttons and emoji, not a chat box, then builds a starting set from the answers. Also: Spotify history integration, typeahead search, an Energy Arc that updates live while you drag.
- **Stage 3 — Energy Arc + recommendations:**
  - 🔥/❄️ feedback buttons
  - **set fatigue detection** (an alert after about 15 minutes of nonstop bangers)
  - **BPM fatigue and key fatigue alerts** (too long at one tempo, or stuck in one area of the wheel)
  - **time awareness** (a peak-hour countdown based on the gig's start and end time)
  - **crowd tap reactions**
- **Stage 4 — Perform mode and Chill mode:**
  - **Chill mode:** full-screen visualizer, music playing, recommendations, and QR code guest requests
  - **Perform mode:** a dual view, with the DJ's dashboard on one screen and the crowd visualizer on another
  - the **color-language arc** (blue = building, red = peak, purple = comedown)
  - a **set progress indicator**
- **Stage 5 — Post-set review:**
  - **rate the set 1–5 and add notes**
  - **track graveyard** split into "never play again" and "always play"
  - **pattern recognition** over time
  - **export to a Spotify playlist** (so it can go on through Soundiiz to Beatport)

### From the Bug Log (still open)

- **Energy Arc Y-axis range is too wide.** It shows a fixed span like 112–146 even when the tracks are 122–127; it should be about 118–136. Only fix `computeYAxisRange` in `components/energy-arc.tsx` (the `BPM_AXIS_PADDING` / `TIGHT_BPM_SPAN` constants aren't being applied). Don't touch `SVG_HEIGHT` or the layout.
- **Energy Arc clips the last track off the right edge with 6 or more tracks.** Fix this after the Y-axis fix, together with the horizontal scroll item below. An earlier attempt at the scroll broke the chart geometry and was reverted to commit `3cfa62c`, so apply it carefully on top of a clean base.

### From the Build Log ("next session" items never done)

- **"Add to Set" button on bridge track cards**
- **Collapsible section headers** on the Compatibility results (all open by default; click to collapse)
- Raise the analysis timeout from 8s to about 12s and show a **"still analyzing…"** message, so slow first lookups don't vanish
- Spotify search **debounce of ~800 ms plus an in-memory search cache**, to stop 429 errors
- **Wire up the `comparisons` table** in the UI (recently compared tracks), or confirm the History page already covers it
- **Evaluate Turbopack vs Webpack**: there have been recurring corrupted-cache panics. Recommend one with evidence, and only switch if it's clearly better.
- **Rekordbox XML import** (bring an existing Rekordbox playlist into a gig or set) as well as export
- **Supabase Auth** (it was deferred while I was the only user): optional accounts so data syncs across devices, with a one-time claim of the existing `client_id` data. Guest mode keeps working.

### From the Ideas Backlog

- **Design:** glowing Camelot wheel; album artwork as a blurred background on cards; a rich dark texture instead of flat black; **BPM tap tempo**.
- **Set Planner rows:** album artwork across the full row at 15–20% opacity, with a dark overlay behind the text.
- **Mix badges:** replace the current BPM-only logic with multi-factor labels:

  | Condition | Badge |
  | --- | --- |
  | BPM change < 3, key compatible | Smooth Mix |
  | BPM change < 3, key adjacent | Subtle Shift |
  | BPM up 3–6, key compatible | Building Energy |
  | BPM up 3–6, key adjacent | Energy Push |
  | BPM down meaningfully | Wind Down |
  | BPM change 6+ either way | Hard Transition |
  | Large BPM drop only | Energy Drop |

- **Energy Arc:**
  - maximize into a full-screen pop-up
  - horizontal scroll at a fixed 160 px per track (fix the Y axis first)
  - a node ring colored by the compatibility of the next transition
  - auto-scroll to a newly added track
  - the connecting line colored cool-to-warm as energy builds
  - a visible cue for the drag-to-adjust handle
  - a mini Camelot wheel pop-up on node hover
- **Recommendations:** "Tracks that would fit your set," based on the last track in the set, with the mix badge pre-calculated, sorted Perfect Match first, one click to add, and BPM direction shown (building or winding down). Use Last.fm `artist.getSimilar` / `track.getSimilar` / `artist.getTopTracks` for discovery. (Spotify `/recommendations` and `/audio-features` are deprecated for third-party apps, so don't depend on them.)
- **Placeholder pool:** a mix of real cached tracks from `tracks_cache` and the hard-coded pool, which stays as the seed and fallback.
- **Stage 2–6 ideas:**
  - recently played tracks auto-filled into search (needs Spotify OAuth; best effort)
  - collaborative playlist for parties
  - guest requests via QR code
  - track graveyard visualization
  - mobile crowd-facing display
  - waveform preview on hover
  - set sharing with other DJs (a 1001Tracklists-style tracklist page)
  - Rekordbox export
  - local file scanner (tracks I already own)
  - key/BPM detection from an uploaded audio file
  - Beatport wishlist / buy list
  - Festival Match (my taste vs a festival lineup)
- **Future vision:** Perform mode with a live visualizer, and post-set review with pattern recognition.
- **Personalized bridges:** when Spotify OAuth exists, seed bridge suggestions with the user's recent or top tracks.
- **Last.fm, more uses:** `user.getTopArtists` for personalization.
- **Genres for modern artists:** when Spotify OAuth is connected, also pull genres from `/me/top/artists`.
- **Comparison history** and **recently compared tracks**.
- **More sources:** SoundCloud and Hypeddit links on tracks where they can be found (link out only; no downloading).

Soundiiz and Beatport don't offer public write APIs. Build buy lists with Beatport search links and exports that those tools can import. Don't scrape anything behind a login.

---

## Ground rules

1. **Branches and PRs.** One branch and one PR per phase, branched from `main`, named like `murmur/phase-2-dig`. If a later phase needs an earlier one, branch from the earlier phase's branch and say so in the PR. Don't merge anything, don't force-push, and don't touch other branches.
2. **Database.** Every schema change is a SQL file in `supabase/migrations/` that **only adds** new tables, columns and indexes, with **RLS on and policies scoped to `client_id`** (or to share tokens for read-only views). Never drop or alter existing columns. Never touch tables starting with `sf7x7_`, because that's a different app in the same project. **Don't apply migrations to the production Supabase project.** Test them against a local Postgres or Supabase instance in your VM, or a Supabase branch if one is available. I'll apply them after review.
3. **Secrets.** Never commit keys or `.env` files, and never print secret values in logs or PRs. Read keys from env: Spotify, Supabase, RapidAPI/SoundNet, GetSongBPM, Last.fm, and a new `PERPLEXITY_API_KEY`.
4. **Mock mode is required.** You probably won't have all the API keys. Build `MOCK_APIS=1`, which serves realistic fixtures for every external provider (Perplexity research, ReccoBeats, SoundNet, GetSongBPM, MusicBrainz, Last.fm, Deezer, Spotify), including a canned 50-track research run that streams in over about 20 seconds. **The whole Dig → Review cycle must work end to end in mock mode**, so every screenshot can be taken without keys. Commit 3–4 short royalty-free or generated audio clips for previews and visualizer testing, never copyrighted audio. *(Owner override 2026-12-09: don't commit the audio files — synthesize them at runtime; see CONVENTIONS.md "Media policy".)*
5. **Cost guardrails.** This is a public site running on my keys. The Perplexity research route needs a per-visitor daily cap, a global daily cap (configurable through env), result caching per normalized brief, and a clear "research is paused" state when a cap is hit.
6. **Audio.** Use only 30-second previews from the existing providers, plus audio the user provides themselves (microphone/line-in, or local files they pick). Never download or store full tracks on the server. Local files stay in the browser.
7. **Keep what works.** Compatibility, Bridge tracks, What's Next, Set Planner, Favorites and History must keep working, and existing saved setlists and favorites must still load. Keep the current visual language: dark zinc cards, the purple-to-blue animated gradient, and the artwork mosaic background. New pages should look like they were always part of the app.
8. **You can run things.** My old Cursor rules said "no Playwright, no dev server." They don't apply here. In your VM, run the dev server, run Playwright, and take as many screenshots as you need.
9. **Stay in scope.** Build what's listed. Put any other ideas in `qa/IDEAS.md`.

---

## Screenshots: how to take them

> **Owner override (2026-12-09, 00:13Z) — screenshot scope:** "Screenshots from here on: only show what you changed in that phase. For every change, give a before/after pair of the same scene, same camera and same time of day, labeled with what changed. Skip the full screenshot matrix until the final QA phase." Refined at 00:15Z: "Only show what you changed in that phase. For each change, give one before/after pair of the same scene, same camera and same time of day, labeled with what changed. Don't post a screenshot that looks the same as one already posted. If a change has no visible difference (like a perf fix), skip the screenshot and show before/after numbers instead. Skip the full screenshot matrix until the final QA phase." This supersedes the per-phase screenshot lists below (Phase 0 item 3's full matrix, Phase 2/3/5 matrices); the full matrix happens only in Phase 9. See CONVENTIONS.md "Screenshot policy".
>
> **Owner override (2026-12-09):** no media is committed to the repo — see CONVENTIONS.md "Media policy". Screenshots/videos are still captured to `qa/screenshots/…` / `qa/videos/…` locally (gitignored), shared via Murmur PR uploads, and captioned in each phase report. Mock audio is synthesized at runtime instead of committed.

- Use Playwright with headless Chromium, at 1440×900 desktop and 390×844 mobile.
- Save to `qa/screenshots/<phase>/<NN>-<short-description>.png`, and give each one a one-line caption in that phase's report.
- Use **before/after pairs** for every change to an existing screen.
- For the visualizer, also record a **short video** of 10–20 seconds (Playwright video or canvas capture) for each visual preset, and commit them as `.webm` files.
- Write a reusable script, `qa/capture.mjs`, that walks the full cycle in mock mode (brief → pool → reactions → set → exports → perform → review) and screenshots each step. Run it at the end of every phase.
- Save the browser console output for every run, and fix every error you see.
- Embed the key screenshots in each PR description.

---

## Phase 0 — Baseline audit and Krate teardown (QA tooling only)

1. Install, build and run the app, plus `npm run lint` and `npm run build`. Record any failures.
2. Add `MOCK_APIS=1` with fixtures for the **existing** providers only, so the current app runs with no keys.
3. Screenshot every page and state as it is today (empty, one track, results, error states, mobile).
4. **Krate teardown:** unminify the bundle and serve it statically. Screenshot every Krate screen you can reach (some will be empty without the server). Write `qa/KRATE_SPEC.md`: every screen, state, piece of copy, API route the client calls and data shape you can infer, and how each one maps onto MixInKey.
5. Write `qa/BASELINE.md`: what works, what's broken, every console error, and your top 10 issues ranked by severity.

PR: `murmur/phase-0-baseline`

## Phase 1 — Foundations

1. **Information architecture.** Restructure navigation around the cycle: **Dig, Plan, Prep, Play, Review**, with Compatibility, Favorites and History still reachable. Update the sidebar and mobile nav. Add a small "cycle" indicator so a gig moves visibly through the 5 stages.
2. **Gig as the core object.** A gig has a name, brief, date, venue/vibe notes, status (digging → planned → prepped → played → reviewed), its pool, its set(s), its perform log and its review. Write the migrations for `gigs`, `gig_pool_tracks`, `gig_bench_tracks`, `track_reactions`, `taste_profiles`, `research_runs` (status, log lines, counts), `perform_sessions`, `perform_events`, `guest_requests` and `share_tokens`. All of them get RLS by `client_id`.
3. **Shared track model.** Write one TypeScript type and normalizer used everywhere: title, artist, BPM, key, Camelot, energy, genres, artwork, preview URL, sources, confidence and provider. Migrate the existing code onto it without changing behavior.
4. **Test setup.** Add Vitest (or the Node test runner) for `lib/`, and Playwright for end-to-end tests, with `npm test` and `npm run test:e2e` both running in mock mode. Add tests for `lib/camelot.ts`, `lib/compatibility-score.ts` and `lib/bridge-path.ts` first.

PR: `murmur/phase-1-foundations`

## Phase 2 — Dig (Krate, rebuilt inside MixInKey)

> **Owner override (2026-12-09 00:26Z):** "A separate agent is building the recommendation engine in lib/recs/ on murmur/recs-* branches, and it owns What's Next and Bridge tracks. Don't build a competing engine. In Phase 3 (Plan) and Phase 2 (bench), call its getRecommendations() interface. It will post the interface on your PR." See CONVENTIONS.md "Ownership boundary".

1. **Brief screen** with plain-English input, an optional gig name, genre/style chips, example briefs, and "tracks I already want" (using the existing track search).
2. **Research engine.** Run 3 parallel Perplexity searches from different angles (for example, Beatport edits of mainstream tracks, underground picks that fit, and era/throwback picks shaped by the taste profile). Extract candidates as structured output and dedupe them.
   - Run **every candidate through MixInKey's BPM/key pipeline**. Store both Krate-style web sources and provider data. Mark agreement or disagreement as a **confidence score**, and show the sources.
   - It has to be **durable**: a run keeps going and saves progress if the tab closes, and reopening the gig picks up where it left off. Choose Vercel Workflow, or a job table plus a worker route with polling or streaming, and justify the choice in the PR. Tracks appear live as each one is verified, with a research log panel.
   - Handle failures: a provider times out, the cap is hit, there's no key, or nothing gets verified ("Nothing verified. Check the research log, then re-dig.").
3. **Pool of 50** with all 4 sorts, previews, transition badges (using the new multi-factor logic from Phase 3), wildcards with their label, and artwork. On mobile it stays usable with one thumb.
4. **Bench and reactions** with all 4 reactions exactly as specified. 🔥 and 🧊 change future research and bench ranking. The bench refills automatically, and the pool stays at 50. Every reaction gets a toast in Krate's voice ("Fire. Finding more like this for the bench." / "Iced. Replaced and steering away from that lane.").
5. **Taste profile**: the 10-question quiz, retakeable, plus a "What MixInKey knows about you" page showing quiz answers and learned signals, with a reset button. The profile shapes research prompts and ranking.
6. **Gig list**: all gigs with status, date, pool size and a cycle indicator.
7. **Second way in: seed one track.** Instead of writing a brief, the user picks one track and answers 4–6 **vibe questions using buttons and emoji** (no chat box): room size, time slot, crowd, energy target, vocals, and so on. That becomes a brief and starts the same research flow.
8. **Popularity slider (underground ←→ mainstream)** on the brief screen. It shapes the research prompts and pool ranking, and is also available in search, recommendations and bridges.
9. Show **energy and danceability** on track cards wherever a provider returns them.

Screenshots: every step of a brief → streaming research → finished pool → reactions → bench refill, plus the taste quiz and profile page, desktop and mobile.

PR: `murmur/phase-2-dig`

## Phase 3 — Plan

> **Owner override (2026-12-09 00:26Z):** recommendations, gap-filling candidates and bridge suggestions come from the separate recs agent's `getRecommendations()` (`lib/recs/`); it owns What's Next and Bridge tracks. See CONVENTIONS.md "Ownership boundary".

1. **Pool → set handoff.** "Build a set from this pool": choose a set length (in minutes or number of tracks) and an arc shape (Slow burn / long arc, Bangers from minute one, Peak in the middle, Around the Camelot wheel, Custom). Auto-order the tracks to fit the arc while maximizing harmonic compatibility. Write it as a scored search (greedy plus local improvement is fine), document it, and unit-test it. The result opens in the Set Planner, where it can still be dragged around.
2. **Gap filling.** Where a transition scores badly, offer bridge tracks from the pool and bench first, then from the existing bridge engine.
3. **Multi-factor mix badges** from the table above, replacing the old logic everywhere. Unit-test every rule.
4. **All 7 Energy Arc items**: maximize pop-up, horizontal scroll at 160 px per track with the Y-axis fix, compatibility node rings, auto-scroll, cool-to-warm line color, drag handle cue, Camelot mini-wheel on hover.
5. **Set Planner rows** with the artwork background treatment. Also ship the **glowing Camelot wheel**, the **artwork background blur on cards**, and the **rich dark texture**.
6. **"Tracks that would fit your set"** recommendations as specified, drawing on the gig's bench, the pool, the cache and Last.fm similar tracks.
7. **Hybrid placeholder pool** (cache plus seed).
8. **Energy Arc bugs first:** fix the Y-axis range (`computeYAxisRange` only), then the clipping with 6+ tracks, then horizontal scroll. Screenshot before/after with sets of 4, 8 and 20 tracks.
9. **Color-language arc**: blue = building, red = peak, purple = comedown. It's an option alongside the cool-to-warm line, and the same colors are used in Perform mode.
10. **Fatigue and pacing alerts** in the planner:
    - **set fatigue** (more than ~15 minutes of peak-energy tracks in a row)
    - **BPM fatigue** (too long within ±2 BPM)
    - **key fatigue** (too long in one area of the wheel)
    - **time awareness**: given the gig's start/end time and planned peak hour, show where the set's peak falls relative to it

    Thresholds are configurable. Each alert links to a suggested fix.
11. **Bridge cards get "Add to Set"**, and **Compatibility results get collapsible section headers**.
12. **Rekordbox XML import** brings a Rekordbox playlist into a set or a gig pool. Parse it in the browser and enrich each track through the pipeline.

Screenshots: before/after for the arc, the badges, the rows and the wheel; an auto-built set for each arc shape, with its Energy Arc.

PR: `murmur/phase-3-plan`

## Phase 4 — Prep

1. **Exports.** Rekordbox XML (validated against Rekordbox's documented XML schema, with library path and filename pattern settings like Krate had), M3U8, CSV with all fields, and a Beatport buy list as an HTML/CSV of search links. Write tests that parse each export back in.
2. **Local library match.** Using the browser File System Access API, with a file-input fallback, the user picks their music folder. Read the tags in the browser (title, artist, BPM, key if tagged) and match them to the set and pool: "You own 32 of 50; 18 to buy." The buy list only includes what's missing. Files never leave the browser.
3. **Key/BPM from an uploaded file.** The user drops in a file and Essentia analyses it in a Web Worker, with progress shown. The result can replace a low-confidence value (the user confirms).
4. **BPM tap tempo** tool, available anywhere a BPM is shown.
5. **Waveform preview on hover** for any track with a preview, generated client-side and cached.
6. **Prep checklist per gig**: all tracks owned, no missing BPM/key, no red transitions left (or each one acknowledged), export done. The gig moves to **prepped** when it's complete.

PR: `murmur/phase-4-prep`

## Phase 5 — Play: Perform mode and the live visualizer

This is the centerpiece. Make it beautiful and useful in a dark booth.

1. **Perform mode** (full screen, large type, high contrast, readable from 1 m away):
   - now playing (artwork, title, artist, BPM, Camelot) and up next with its mix badge
   - elapsed time and remaining time for the set
   - a **mix cue** showing when to start the transition, based on planned track lengths
   - big Next / Back / Swap buttons, keyboard shortcuts (space, arrows), and an **off-plan** action that searches the pool and bench for the best-compatible track for right now
   - wake lock so the screen doesn't sleep
   - everything is logged to `perform_events` with timestamps: track started, skipped, swapped, off-plan, requests accepted
2. **Live visualizer.** These are the audio sources, in priority order:
   1. **Microphone / line-in** (`getUserMedia`, with a device picker) so it reacts to the actual set coming out of the mixer or the room.
   2. **Preview playback** for testing.
   3. **No audio:** a **BPM-locked clock** driven by the current track's BPM, with **tap to resync the phase** so it still pulses on the beat.

   Build Web Audio analysis (FFT bands, onset/beat detection that falls back to the BPM clock) and at least **4 visual presets** in WebGL or canvas, for example:
   - a Camelot-wheel ring that glows on the current key
   - an artwork-color particle field
   - bass-driven tunnel or bars
   - a minimal strobe-safe preset

   The preset's palette and intensity follow the planned **energy curve** (cooler and calmer in warm-up, hotter at peak). Add a **photosensitivity-safe mode**: no flashing faster than 3 times per second, on by default. Target 60 fps at 1080p on a laptop GPU and degrade gracefully.
3. **Crowd-facing display.** "Open crowd screen" opens a second window or tab, synced over `BroadcastChannel` (and over Supabase Realtime for a different device, through a share token). It shows the visualizer, the current track if the DJ chooses to show it, and a QR code for requests.
4. **Guest requests via QR.** A public request page linked to the session, with no login. Guests search and request a track, with rate limiting and a profanity filter. The DJ sees a request queue where each request is **scored for compatibility with what's playing now** and with the remaining set, and can accept (it slots into the set at the best position) or dismiss it.
5. **Collaborative party playlist.** A shareable link where friends add tracks to a gig's pool ahead of time (moderated by the DJ).
6. **Dual view.** Perform mode is the DJ's dashboard on one screen and the crowd visualizer on the other (point 3). Make the pairing clear and reliable: show a "connected" status, and reconnect automatically.
7. **Chill mode** for house parties and pre-games, where nobody is mixing:
   - full-screen visualizer
   - music playing: preview playback in mock mode, plus Spotify Web Playback SDK behind a flag if OAuth and Premium are available (best effort; document the limits)
   - rolling recommendations that stay harmonically compatible with what's playing
   - the QR request flow
8. **Live set intelligence in Perform mode:**
   - **color-language arc** with a "you are here" marker
   - **set progress indicator**
   - **peak-hour countdown**
   - live **fatigue alerts** (set, BPM, key) shown as quiet, glanceable chips, not pop-ups
9. **Crowd tap reactions.** On the crowd request page, guests can tap 🔥 / ❄️ / 🙌 during the current track. The DJ sees a live reaction meter, reactions are saved in `perform_events`, and they feed into the review.

Video for each preset in each audio source mode (mic simulated with a fake media stream in Playwright, plus preview and BPM clock). Screenshots of Perform mode at each stage of a set, the crowd screen, the request page on mobile, and the DJ's request queue.

PR: `murmur/phase-5-play`

## Phase 6 — Review

1. **Post-set review page**, generated from the perform log:
   - planned vs played, as side-by-side timelines
   - every transition with its badge, including which ones were off-plan
   - the key journey around the Camelot wheel (animated)
   - the BPM/energy curve, planned vs actual
   - requests taken
   - set length
2. **Pattern recognition across all of the DJ's sets:**
   - favorite keys and key moves
   - typical BPM ramp
   - most-played tracks and artists
   - tracks always iced or never played
   - how often they go off-plan, and when
   - in plain-English insight cards, like "You leave the plan most in the last 20 minutes."

   Insights feed back into the **taste profile** and future research, which closes the loop.
3. **Track graveyard visualization**: tracks that got iced, skipped or never played, shown as a graveyard or archive you can bring tracks back from.
4. **Shareable tracklist page** (read-only, token-based, 1001Tracklists-style): artwork, timestamps, BPM/key, and an embedded SoundCloud/Mixcloud link if the DJ adds one.
5. **Backup and restore** for all of a visitor's data (JSON export/import, plus a rotatable backup token), like Krate's.
6. **Rate the set 1–5 and add notes** on the review page. Ratings feed into pattern recognition (for example, "your 5-star sets peak later").
7. **Graveyard split** into "never play again" and "always play" lists, editable from the review and from any track card. Both lists affect future research, bench ranking and recommendations.
8. **Crowd reactions in the review**: per-track reaction counts from the crowd tap feature, and which transitions got the biggest response.

PR: `murmur/phase-6-review`

## Phase 7 — Integrations and stretch items (best effort, honest notes)

1. **Spotify OAuth** (PKCE) with the scopes `user-read-recently-played`, `user-top-read` and `playlist-modify-public`. It powers:
   - recently played tracks filling in search automatically
   - personalized bridge seeds
   - genres from `/me/top/artists`
   - **export a set or pool to a Spotify playlist** (the Spotify → Soundiiz → Beatport step of my workflow)

   Recently played used to return 401; fix it properly. If it can't be tested without real credentials, build it behind a flag, test it with mocks, and document the setup steps for me.
2. **Optional accounts (Supabase Auth)** with a one-time claim of the existing `client_id` data onto the account. Guest mode keeps working. Treat the claim as permanent and risky: make it idempotent, prevent two claims racing, and test it.
3. **SoundCloud and Hypeddit links** on track cards where they can be found through research (link out only).
4. **Last.fm `user.getTopArtists`** as an optional personalization source (the user enters their Last.fm username).
5. **Festival Match**: paste a lineup (or a festival page URL, researched through Perplexity), and score each artist against the taste profile and set history. Output: must-see, maybe, skip, with reasons.
6. **Beatport wishlist**: there's no public write API, so build "export to Beatport-compatible list" plus search links, and explain the limit in the UI.

PR: `murmur/phase-7-integrations`

## Phase 8 — Hardening

1. **Security pass:** RLS on every new table, tested (one visitor can't read another's data, and share tokens are read-only); rate limits on every route that costs money; input validation with Zod on every API route; no secrets in client bundles (check the build output).
2. **Performance:** Lighthouse on every page (desktop and mobile) before and after, with a table in the PR. Fix the worst offenders. The artwork mosaic has to stay cheap (it already pauses when the tab is hidden; keep that).
3. **Accessibility:** keyboard navigation through the whole cycle, focus states, color contrast, `prefers-reduced-motion` (which turns the visualizer down), and screen reader labels on custom controls.
4. **Error and empty states** everywhere. Every external provider failing must degrade gracefully. Prove it by running the cycle with each mock provider forced to fail.
5. Bring test coverage of `lib/` above 70%, and make the e2e tests cover the full cycle in mock mode.
6. **Pipeline reliability:**
   - analysis timeout raised from 8s to ~12s, with a "still analyzing…" state
   - Spotify search debounce of ~800 ms plus an in-memory cache
   - backoff on 429s for every provider
   - remove dead code for the dead-end providers (AcousticBrainz, AudD) if any is still there
7. **Turbopack vs Webpack**: reproduce or rule out the corrupted-cache panics, then recommend one with evidence. Only switch if it's clearly better.
8. **Secrets:** list every env var that was ever exposed or flagged (the RapidAPI key, the Supabase secret key, and `SPOTIFY_CLIENT_SECRET`, which was flagged as readable in Vercel) and write a **key rotation checklist** for me. Don't rotate anything yourself.

PR: `murmur/phase-8-hardening`

## Phase 9 — Final QA and report

1. On a local branch that merges every phase branch (don't push it), run the full `qa/capture.mjs` cycle, plus lint, build and all tests.
2. Write `qa/COMPARE.md`: baseline vs final screenshots side by side for every original page.
3. Record one **3–5 minute walkthrough video** of the whole cycle in mock mode: brief → research streaming in → reactions → auto-built set → exports → Perform mode with the visualizer and a guest request → review page with insights. Commit it as `qa/walkthrough.webm`.
4. Write `qa/FINAL_REPORT.md`:
   - each phase in 2–3 lines, with its PR link
   - what you verified and how
   - what you **could not** verify: anything that needs real API keys, real Spotify OAuth, a real Rekordbox import, real mic input in a club, or a real GPU
   - the migrations I need to apply, in order
   - the env vars I need to set, and the key rotation checklist
   - the final state of `qa/ROADMAP_COVERAGE.md`: every roadmap item, with which PR shipped it, or why it's partial or blocked
   - the PR merge order and any conflicts between PRs
   - remaining bugs, ranked
   - your top 5 ideas from `qa/IDEAS.md`
5. Update `README.md` for the new cycle (features, architecture, mock mode, and how to run the tests).

PR: `murmur/phase-9-final-qa`

---

## Reporting

- Keep a running log in `qa/LOG.md`. Add a timestamped entry every time you start or finish a step, hit a blocker, change plan, or make a judgment call. I'll read this afterwards to see how you worked.
- Each PR description should cover what changed, why, how it was tested, screenshots or videos, migrations, env vars, and known limits.
- Be honest. Don't say anything is verified unless you ran it. If something is half done, say so.

## Done means

- 10 PRs open (phases 0–9), each passing lint, build and tests in mock mode
- The full Dig → Plan → Prep → Play → Review cycle works end to end in mock mode
- Screenshots for every phase, visualizer videos, and the walkthrough video
- `qa/LOG.md`, `qa/BASELINE.md`, `qa/KRATE_SPEC.md`, `qa/ROADMAP_COVERAGE.md`, `qa/IDEAS.md`, `qa/COMPARE.md` and `qa/FINAL_REPORT.md` written
- Every roadmap item in the coverage file is marked shipped, partial (with what's missing) or blocked (with why)
- No secrets committed, no production database changes, nothing merged
