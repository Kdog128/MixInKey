# Changelog

User-facing changes, newest first. Each entry names the phase or PR it ships in.

## Unreleased

### Unique migration versions (release)

#### For developers

- `20261210010000_tracks_cache_quality.sql` (cache builder, #112) reused version `20261210010000`, which `recs_golden` (#120) already had. It's renamed to `20261210030000_tracks_cache_quality.sql` with the SQL unchanged, and its references are updated.
- A new unit test (`qa/db/migration-versions.test.ts`) fails if two migration files ever share a version. `qa/db/check-schema.sql` now covers the cache builder's 11 `tracks_cache` columns.

### Ranking fixes from the code review

Kdog128/MixInKey#133, for the ranking findings in `qa/CODE_REVIEW.md` (Kdog128/MixInKey#52 and #53).

#### Fixed

- A track played after an unreleased "ID" in a set is no longer described as played right after the seed: ID rows keep their place in pasted and fetched tracklists.
- A collaboration credited in a different artist order in another set, or a song's original and remix on one Beatport chart, now counts once, so its reason no longer shows a split score or a phantom extra chart.
- A UK garage seed no longer matches garage rock, and a similar artist is credited at its strongest match.
- Mashups with an unbracketed "feat." in the first title ("Song feat. X / Other Song") are recognised. A slash inside a credit ("(A/B Remix)") is no longer taken for one.
- A remix is no longer given the original mix's Beatport release (title, BPM, key, link), or the other way round.
- "Song - Artist-X Remix" is recognised as a remix of "Song", and so are credits with words after the remix word ("(X Remix Edit)", "[X Remix Extended]"). What's Next no longer suggests Track 2's own remix under such a credit.
- A track whose ReccoBeats data has only its BPM or only its key gets the other half from SoundNet, instead of being dropped.
- Own-playlist picks no longer lose playlists for half an hour after one failed to load.
- A 1001Tracklists row with an apostrophe in a double-quoted title ("Don't Stop") is no longer cut short.
- **Bridge Tracks** through the cache keeps to the pair's style: among equally short paths it takes the one whose tracks share the two tracks' genres or artists, then the smoothest key moves. An amapiano pair no longer bridges through whichever house tracks were cached first, so the same few tracks stop turning up in most bridges.

### AI picks and MCP review fixes (release)

Kdog128/MixInKey#108, for the review findings on Kdog128/MixInKey#50 that Kdog128/MixInKey#102 and #65 (via #120) didn't cover. Those already fixed the deadline, the up-front key check, the refusal reason, the MCP header check and the re-ask `exclude`.

#### Fixed

- When Claude's list of picks has a mistake in it, Claude now gets the error and fixes the list, instead of the run ending with "Claude didn't submit any picks".
- The MCP `recommend_next_tracks` tool no longer says a track has no BPM and key when MixInKey's cache has one and a lookup finds the other. The AI picks tool uses the same helper, preferring cached values.
- AI picks find tracks in MixInKey's cache that mix on tempo, instead of sometimes getting only tracks at the wrong BPM.
- Cached AI picks are kept apart by Track 1's name, artist and album, so picks checked without them (which could include a song mashed into Track 1) aren't reused for a request that has them.

### Migrations safe to re-run (release)

#### For developers

- Every file in `supabase/migrations/` can be run again. The 14 bare `create policy` statements are guarded with a `pg_policies` check. The three functions production hardened with `search_path = ''` pin it in their files too, so re-running a file can't undo it.
- `pnpm test:db` applies every migration twice and runs `qa/db/check-schema.sql`. That's a new read-only check you can paste into the Supabase SQL editor to see which files production is missing. `docs/MIGRATIONS.md` covers how production is migrated and the rules for new files.

### New this week in What's Next (recs part 11)

#### Added

- **New this week.** What's Next checks this week's new releases from Track 2's artists and artists like them ("New from Nova Rae this week"). Any pick released in the last 7 days, whichever source found it, gets a **New this week** chip and a small nudge up, so fresh promos aren't buried under older tracks.

#### Changed

- The fixture golden-set test now fails when a 👎 pick reaches a top 3 or a seed loses all its 👍 picks, instead of below +0.80. New picks nobody has rated yet lower the score but aren't regressions; the score is still reported in every PR.

#### Fixed

- A new release that the AI also picked keeps its **New this week** chip. AI picks get the chip themselves too, when their tools saw the release date.
- **New this week** finds new releases on Spotify's Personal tier too. Spotify's new-releases feed isn't available there, so What's Next now searches Track 2's artists (and a few similar ones) for albums released in the last two weeks instead.

### Variety in What's Next (recs part 10)

#### Changed

- What's Next shows at most one track per artist. Two tracks by the same artist (or with a shared credit) no longer take two of the three slots.
- The third pick is a **✨ wildcard**: the best track a different source found, or failing that one that takes the set a different way (say, an energy drop after two same-key picks). It's labelled, and its reason starts with "Wildcard". The first two stay the safest picks.

### Label & remixer graph in What's Next (recs part 9)

#### Added

- What's Next also looks at who made Track 2 and where it came out. It finds remixes its artists made for others ("A John Summit remix"), other tracks on its label ("Also on Defected"), and, when Track 2 is a remix, the remixer's own tracks ("By Hot Since 82, who remixed it"). These picks carry a **Label & remixers** badge and meet the same style, key and BPM bar as the rest.

#### Fixed

- The label & remixer graph works on Spotify's Personal tier: its searches asked for 20 tracks where 10 is the limit, so they all failed and the graph found nothing on Spotify. It also recognises remixes credited after a dash ("Witch Doctor - Hot Since 82 Remix"), and no longer takes "(Radio Edit)" for a remix by "Radio". When Track 2 is one remix and Beatport only knows another, the graph no longer uses the other remix's remixer and label.

### Vibe chips on What's Next (recs part 8)

#### Added

- **Same energy · Build · Cool down** chips above What's Next. Pick one and the list re-ranks by how each track's energy compares with Track 2's: Build favours a small lift, Cool down a small drop, Same energy the closest match. Matching picks say so at the start of their reason ("Lifts the energy · …"). Tap the chip again for the plain list.

#### Fixed

- With a vibe picked, a slow ReccoBeats no longer holds What's Next: the energy lookup gives up within the time budget and the picks fall back to tempo and key.
- AI picks follow the vibe too. They're scored by how their energy compares with Track 2's, and say "Lifts the energy" or "Brings the energy down" like the rest of What's Next.

### Library and set history in What's Next (recs part 7)

#### Added

- **In your library.** If you've scanned your music folder for the Prep library check, What's Next moves tracks you already own up and marks them **In your library**. The scan stays in your browser; only the list of picks is matched against it.
- **Fresh picks over repeats.** Tracks you played in your last 3 Perform sets sink below fresh picks. When one still shows, its reason says when ("In your set on 5 Dec").

### 🔥/🧊 on What's Next (recs part 6)

#### Added

- **🔥 / 🧊 on every What's Next pick.** 🔥 ("more like this") moves the track up and lifts its artist and styles in later suggestions; the reason line says so ("You 🔥'd this", "You 🔥'd Duskline"). 🧊 ("less like this") takes the track out and never suggests it again. Taste reorders tracks that already meet the bar; it never lets a weaker one in.
- The reactions are the same ones Dig and the Set Planner use. A 🔥 in What's Next teaches the Taste page and Dig's ranking, and a 🔥/🧊 on a Set Planner track counts in What's Next on the same device.

#### Fixed

- A 🧊'd track no longer comes back under **AI picks** once What's Next drops it.
- Taking back or switching a 🔥/🧊 undoes exactly what it taught your taste, even if the track's genres have changed since.
- Two 🔥/🧊 sent at once (two tabs, a quick double tap) both count; one used to overwrite the other's learning.
- A 🔥/🧊 in Dig no longer overwrites what a What's Next 🔥/🧊 taught your taste at the same moment. Dig now saves its learning on top of the latest taste, the way What's Next does.
- Dig and What's Next keep one running total of your taste. Taking back What's Next 🔥s no longer cancels a Dig 🔥 for the same artist when you'd gone past the maximum.
- After **Reset learned signals** on the Taste page, taking back (or switching) a 🔥/🧊 you made before the reset no longer marks the artist down, even one saved while the reset was under way. Those reactions stopped counting at the reset.
- A 🔥 tapped twice in Dig, or in two tabs, counts once.
- What's Next goes by your latest 🔥/🧊 on a song across devices: a 🧊 on another release from your phone is no longer outweighed by an older 🔥 this browser remembers. If the Set Planner can't save a 🔥/🧊 to the gig and puts the old one back, that doesn't count as a new reaction.
- 🔥/🧊 now move AI picks too, not just the engine's, by the styles you lean into or away from as well as by song and artist.
- A 🧊 on one release of a song (say the Extended Mix) is no longer outranked by an older 🔥 on another release of it.
- If a 🔥/🧊 can't be fully saved, none of it is, so trying again saves it properly instead of leaving your taste out of step with your reactions.
- A song you 🧊'd long ago stays out, however many reactions you've made since. Only your latest 500 used to count.
- A 🧊 you've just made in this browser always counts in What's Next, however many reactions it remembers. Past 300, the newest used to be the ones left out.
- Taking back 🔥/🧊 leaves your taste where it was, in any order, even for an artist you'd already pushed past the maximum. Six 🔥 and six take-backs used to leave the artist marked down, and one 🔥 and six 🧊 taken back 🔥 first left the artist marked up.
- 🔥 (or 🧊) again on a release whose other release you reacted to differently since now counts as your latest word on the song. It used to keep the newer reaction on the other release.
- A 🔥 sent twice at once (a double tap, two tabs) counts once, so taking it back leaves nothing behind. A reaction and what it teaches your taste are now saved together or not at all, so a dropped connection can't leave them out of step. Needs the new `recs_record_reaction` migration; without it, reactions save as before.

### Recs lab and golden set (recs part 5)

#### Added

- **Recs lab** at `/recs-lab`: rate the 3 picks What's Next shows 👍/👎 for a golden set of seeds (the DON'T BELIEVE IT pair plus 20 house, UK garage and Afro house tracks), then **Score engine** to get one number from −1 to +1. Each run is saved with the engine version, so a change that makes picks worse shows up as a lower score next to the earlier ones. Changing a vote quickly saves the last one, and a seed whose run fails says why and offers **Try again**. The page is hidden from search engines and needs `RECS_LAB_TOKEN`.
- `pnpm recs:score` prints the engine's score on the fixture golden set, and `pnpm test` fails if a 👎 pick reaches a top 3 or a seed loses all its 👍 picks. Every recommendation PR reports the score.

#### Fixed

- If the lab can't read its seeds, ratings or scores, it says so instead of showing stand-ins, and **Score engine** no longer saves a score built without them.

### One recommendation engine (recs part 4)

Kdog128/MixInKey#65 (first merged as Kdog128/MixInKey#32, which never reached `main`).

#### Changed

- What's Next asks every source at once (DJ sets, Beatport charts, your playlists, public playlists, Last.fm, the cache, and AI picks you've already asked for). It ranks the results with one blended score: style first, then key, BPM fit and how strongly the sources back the track. Results come back after at most about 8 s of gathering, even if a source is slow.
- A track found by several sources shows up to two of their badges (all of them on hover).
- **Bridge Tracks** now suggests one verified track that mixes cleanly out of Track 1 and into Track 2 (same key, relative key, or a one-step energy move on both sides), in Track 1's style. Each suggestion has a reason, badges, links and up to two alternatives under **Or bridge with**. When no single track bridges the pair, it falls back to the path through MixInKey's cache, as before. Adjacent-key pairs used to be shown as a "direct mix"; they now get a bridge when a clean one exists.

#### Added

- `getRecommendations({ seeds, context, mode, count, sources })` in `lib/recs/engine.ts` with `next`, `bridge`, `set` and `bench` modes. The context takes an energy direction (`up`, `down`, `steady`) and a popularity slider; the What's Next API accepts both as `energy` and `popularity`.

#### Fixed

- When Beatport rules a pick out (its key or BPM no longer mixes), the next best pick takes its place, so What's Next no longer comes back with fewer picks.
- A pick takes Beatport's title, BPM and key only from a release of the same recording. A remix no longer shows the original mix's BPM and key, or the other way round.
- A track that Beatport's key or BPM lifts above a shown pick now takes that pick's place, even if it ranked lower before the correction.
- Beatport's BPM and key re-rank the pick, and its tempo must stay within the same ±10% as the analysed one (±16% on a re-roll).
- A slow Last.fm or Spotify lookup no longer leaves What's Next empty. That covers the lookup that finds a mashup's original songs and the seed's style profile: each is now cut off within the time budget, like the sources already were.
- AI picks asked for with a set so far keep showing in the blend on the next request, instead of disappearing until asked for again.
- AI picks are scored for the energy direction and popularity you asked for, like the rest of What's Next. A cooling track the AI also found no longer outranks a building one when you ask for energy up.
- What's Next shows at most one track per artist ("MEDUZA", "Meduza" and "MEDUZA, Becky Hill" count as one). The next-best track by another artist takes the slot, so the list stays full.
- Neither track of the pair comes back as a suggestion under another Spotify release, even when only its id is known. The Set Planner also leaves out every track already in the set, in any release, however long the set is (it used to check only 200 tracks).
- A DJ set's remix and the original song are no longer mixed up. When a set names "Late Checkout (Dub Remix)" and only the original is known, the original isn't shown as "Played right after it". A remix on Spotify is found as itself.
- A big tempo change no longer comes with a loose key move. Picks a diagonal or two steps away on the wheel stay within ±6% of Track 2's BPM (±10% on a re-roll). Same-key, relative and ±1 moves keep the full ±10%.

### Phase 7 — Integrations

Kdog128/MixInKey#25, branch `murmur/phase-7-integrations` (stacked on Kdog128/MixInKey#24). Pass 7a: Spotify sign-in and listening-based personalization. Pass 7b: optional accounts with a one-time claim of your data, SoundCloud/Hypeddit links and Festival Match. Everything new that talks to an outside account is behind a flag and verified in mock mode only.

#### Added

- **Connect Spotify** (Settings, behind `SPOTIFY_OAUTH`): sign in with Spotify (authorization code + PKCE; the login stays on the server in a sealed cookie). Once connected, **recently played** fills the empty search box, your **top artists and their genres** join your taste profile (Taste → "From your listening"), your recent and top tracks seed Plan and Dig suggestions, and the export dialog can **send a set or pool to a Spotify playlist** — step one of Spotify → Soundiiz → Beatport. Tracks without a Spotify id are listed so you can find them yourself.
- **Last.fm top artists** (Settings): enter your Last.fm username and a period; your most-scrobbled artists and their tags lean every new dig toward what you actually listen to. Read-only.
- **Optional accounts** (Settings → Account, behind `ACCOUNTS`): guest mode stays the default and keeps working. Sign in with an emailed link (or Google and other providers if enabled), then **claim this browser's data** once — with a preview of what it holds and a confirm. On another device, sign in and either **use your account's data there** or **merge that device's guest data into it**. Signing out puts the browser back in guest mode.
- **SoundCloud and Hypeddit links** on pool and bench rows, Set Planner rows of a gig's set, the review's transitions and the shared pool page, wherever research found the track's page there. Link out only — MixInKey never downloads.
- **Festival Match** (Tools → Festival Match): paste a festival lineup — names on lines or separated by commas, with "b2b", day and stage headers and set times all understood — or give the festival's page and MixInKey researches the lineup (public pages only, never behind a login; it counts toward the day's research like a dig). Every act lands in **must-see**, **maybe** or **skip**, each with plain-English reasons ("Your #1 Last.fm artist", "You've played 2 of their tracks in all 5 of your sets", "Your crowds iced them", "On your never-play list", "Similar to …") and a confidence. Artists nobody knows anything about stay a low-confidence maybe rather than a skip.

#### Changed

- The buy list says why it's search links: Beatport has no public API that lets other apps add tracks to your cart or wishlist (export dialog, Prep's library panel, the buy-list page). A Beatport cart / exact-release list is the phases 10–18 track's Phase 15.

#### Fixed

- **Recently played no longer fails with a 401** every time you click into an empty search box: it's only asked for once Spotify is connected, and a connected session refreshes its token instead of losing it after an hour.

#### For developers

- 7a: `lib/spotify-oauth.ts`, `lib/sealed-cookie.ts`, `lib/spotify-session.ts` (`getUserAccessToken` kept for What's Next), `lib/spotify-user.ts`, `lib/spotify-playlist.ts`, `lib/spotify-client.ts`, `lib/lastfm-user.ts`; `learned.listening` in `lib/dig/taste.ts`; routes `/api/auth/spotify`, `/api/auth/callback/spotify`, `/api/me/spotify` (+ `/seeds`, `/playlist`), `/api/taste/listening`; personal seeds through `lib/recs-client.ts`; mock Spotify consent page, PKCE-checked token endpoint and user endpoints; `docs/SPOTIFY_SETUP.md`. No migration.
- 7b: migration `supabase/migrations/20261209046000_accounts_claim.sql` (`account_links`, `client_claims`, security-definer `claim_client_data` / `account_claim_preview` / `client_data_counts` — serialised by advisory locks, idempotent, exclusive; `pnpm test:db` runs concurrent claims from two sessions); `lib/account/`, routes `/api/account`, `/api/account/claim`, `/api/auth/account`, `/api/auth/callback/account`; mock Supabase Auth and the mock DB's claim emulation; `docs/ACCOUNTS_SETUP.md`. `lib/track-links.ts` (strict SoundCloud/Hypeddit host checks; links live in the existing `sources` jsonb). Festival Match: `lib/festival/` (+ README; lineup parser, affinity, scoring, festival-page research), routes `GET /api/festival` and `POST /api/festival/match`, migration `20261209045000_festival_lookups.sql` (the lookup ledger + per-URL cache; the Dig caps count it), mock Last.fm `artist.getsimilar` and a mock festival page.
- New env vars: `SPOTIFY_OAUTH`, `SPOTIFY_TOKEN_SECRET`, `SPOTIFY_REDIRECT_URI` (optional), `ACCOUNTS`, `ACCOUNT_SESSION_SECRET`, `ACCOUNT_OAUTH_PROVIDERS` (optional).

### Phase 6 — Review

Kdog128/MixInKey#24, branch `murmur/phase-6-review` (stacked on Kdog128/MixInKey#23). Pass 6a: the post-set review, pattern recognition and the gig's last two stages. Pass 6b: the graveyard, sharing a set or a pool, and backup & restore.

#### Added

- **Post-set review** (`/gigs/<id>/review`, or **Review the set** when a set ends in Perform mode): built from what actually happened at the decks — the set in numbers (length against the plan, tracks played of planned, off-plan picks, requests, crowd taps); **planned vs played** as two timelines on one clock, in the Energy Arc's colours, with a line from each planned track to where it was played (swaps cross, skipped tracks are hatched, off-plan picks and requests are marked); **every transition** with its mix badge and how it came about (as planned, swapped in, off-plan — with the mix the plan had — or a guest request); the **key journey** walked round the glowing Camelot wheel (it plays once; with reduced motion it stays still and you step through it); **BPM and energy, planned vs actual**, with when each peak landed; the **crowd's 🔥 ❄️ 🙌** per track and the transitions that got the biggest response; and the **requests** you took.
- **Rate the set 1–5 and add notes** on the review. Saving moves the gig to Review.
- **Review in the navigation** (sidebar and phone bar): `/review` lists your played gigs — waiting for a review or rated — and **what your sets say**: plain-English insight cards from every set you've played, like "You leave the plan most in the last 20 minutes.", "Your home keys are 8A and 9A." or "Your 5-star sets peak later.". MixInKey won't call a pattern on too little: nothing before two sets, and thin evidence is labelled an early read.
- **Never play again / Always play:** a list menu on every track card — pool and bench rows, set rows, Perform mode's now playing and up next, the review's transitions — puts a track on one of your two standing lists. Digs and recommendations leave never-play tracks out; digs and the bench lean toward always-play tracks and their artists. The research log says which lists it used.
- **The track graveyard** (`/review/graveyard`, from Review): your two lists, then every track you iced in Dig, skipped at the decks or left unplayed in a pool, as headstones in three plots. **Bring one back** — clear the ice, always play it, or add it to an upcoming gig's pool — or lay it to rest for good. The fog holds still with reduced motion.
- **Share a played set** (1001Tracklists-style): "Share the tracklist" on the review makes a read-only link to `/t/<token>` — the night's tracks with timestamps, covers, BPM, key and the mix badge into each, plus your SoundCloud or Mixcloud recording behind a play button. New link or turn off any time.
- **Share a pool:** a Share button on the gig page's pool toolbar makes a read-only link to `/s/<token>` (the tracks, without your brief).
- **Backup & restore** (Tools → Settings): download everything as one file, restore it in another browser (merge, or replace after asking), or make a backup link you can pull from anywhere — and replace or turn off.
- **Your sets teach your taste profile:** saving a review feeds what your sets show (go-to artists, home keys, your tempo ramp, when you leave the plan) into your taste profile, where research and the bench use it. The Taste page lists it under **From your sets**; **Reset** clears it with the rest.

#### Changed

- **Ending a set moves its gig to played**, and the gig page's Stage card offers **Review the set**; a gig played without Perform mode can be **marked as played** by hand.
- The review uploads anything your browser still has from the set first, and when the site's database isn't updated yet it's built from the log kept in your browser.

#### Fixed

- **Perform mode:** closing the side panel (Running order, Requests, Controller, Visuals) puts keyboard focus back on Perform mode, so Space and the arrows work straight away instead of pressing a status chip.

#### For developers

- One migration (6b): `supabase/migrations/20261209040000_review_share.sql` (`shared_tracklist(token)`, a read-only security definer function). The rating and notes use Phase 1's `gigs.review_rating`, `review_notes`, `reviewed_at`; the taste feed is a new `sets` key in `taste_profiles.learned`; the lists are `track_reactions` rows; backup needs no schema.
- New in 6b: `lib/graveyard/` (+ README), `lib/review/share.ts` + `share-store.ts`, `lib/mix-embed.ts`, `lib/backup/` (+ README); routes `/api/graveyard`, `/api/graveyard/archive`, `/api/gigs/[id]/share`, `/api/share/[token]`, `/api/backup`, `/api/backup/import`, `/api/backup/token`, `/api/backup/pull/[token]`; pages `/review/graveyard`, `/t/[token]`, `/s/[token]`, `/settings`.
- New: `lib/review/` (`log.ts`, `review.ts`, `patterns.ts`, `feed.ts`, `store.ts`, `patterns-store.ts`, `client.ts`), routes `GET/PUT /api/gigs/[id]/review` and `GET /api/review`, `components/review/`, `flushPerformLog` in `lib/perform/use-perform-log.ts`, `CamelotWheel`'s `legend` / `children` props and `camelotWheelPoint`. Mock mode seeds five past nights with perform logs, reactions and ratings.

### Guest and crowd pages (release)

#### Fixed

- A guest page whose link was turned off or has expired stops asking the server every 5 seconds.
- The request and party pages a guest opens from a QR, and the crowd screens, no longer load the app's artwork wall behind the page. On a guest's phone that's about 60 cover images nobody could see.
- Keyboard users on those pages no longer tab through the app's hidden navigation first.

### AI picks and MCP server (recs part 3)

Kdog128/MixInKey#50 (first merged as Kdog128/MixInKey#28, which never reached `main`).

#### Added

- **Ask AI for picks** under What's Next. Claude looks for candidates with MixInKey's own tools (DJ sets, Beatport charts, playlists, Last.fm, the cache) and checks each one. It must be on Spotify, have a real BPM and key that mix from Track 2, and be a real release in Track 2's style. Anything it can't verify is dropped. The picks show with an **AI pick** badge and a one-line reason, and repeat visits show the same picks from the cache.
- Cost limits for AI picks:
  - 5 runs per visitor and 100 in total per day (`RECS_AGENT_VISITOR_DAILY_CAP`, `RECS_AGENT_GLOBAL_DAILY_CAP`).
  - Up to 20 tool calls and 45 s per run.
  - Results cached for 24 h per seed and context.
  - When a cap is hit, the card says "AI picks paused" instead of failing.
  - On Vercel, AI picks stay off until the `recs_ai_usage` migration is applied.
- **MCP server** at `/api/mcp`, so Claude apps and other MCP clients can ask MixInKey for tracks that mix out of a song. It offers `recommend_next_tracks` plus the read-only lookup tools. It needs a token (`MCP_TOKEN`) and is rate-limited. `docs/MCP.md` explains how to connect Claude Code, Claude.ai, Claude Desktop, Cursor and the MCP Inspector.
- In mock mode, scripted Claude responses run AI picks end to end with no keys.

### Phase 16 — Mashup and acapella finder

Kdog128/MixInKey#37 (first merged as Kdog128/MixInKey#20, which never reached `main`).

- **Mashups** (new, under Tools): pick a track and choose **Find vocals** (you have the instrumental) or **Find instrumentals** (you have the vocal).
- **Ranked by fit:** matches are within 3 BPM, in the same or a compatible key, ranked by key fit, tempo, genre and energy. A score and chips show why each one fits.
- **Key shifts:** when pitching the vocal makes the keys mix (e.g. "Vocal −1 → 8A"), the finder says so. It uses the same key-shift rules as Compatibility and the Set Planner.
- **Ready-made parts first:** it looks for acapellas and vocal mixes, or instrumentals, tools and dubs, links the ones on Spotify, and searches Beatport for each.
- **Save idea:** saves a match to a gig or a saved set, with a note. Ideas show as one card with both tracks, on the Mashups page and on the gig's page, with **Open in Studio** to build it.
- Your cache's tracks are held to What's Next's bar too, so radio-stream uploads, untagged uploads and other genres don't show up.
- Saving ideas needs the `20261209070000_mashup_ideas.sql` database update. Until it's applied, the finder works and the ideas cards say so.

#### Fixed (after #37)

- Removing two ideas quickly could bring the first one back. Both now stay removed.
- Changing the mode or the track while a search was running could show results for the old one. The old search's results are dropped now.
- An idea card showed the instrumental's key as where the shifted vocal lands. It now shows the vocal's actual key after the shift (e.g. 3B −1 → 8B over an 8A beat).
- If Saved ideas failed to load, saving a new idea still left the error showing. The list now appears.
- On a large cache, the finder asked Last.fm about tracks that could never match. It now looks up only tracks within 3 BPM and a fitting key, four at a time.
- After you removed a saved idea, its match still said "Saved to …" and couldn't be saved again. It offers **Save idea** again.
- An idea saved while Saved ideas was still loading could vanish when the list arrived. It stays.
- Linking or unlinking a set on a gig now updates the gig's Mashup ideas right away, without a reload.
- Cached tracks with a musical key but no Camelot label were never offered. Their key is read now.
- A recommended track that's also in your cache gets the cache's genres, so it scores the shared-genre points it should.
- With more than 39 candidates, the finder asked ReccoBeats for too many tracks at once and lost every energy reading, so known instrumentals could slip into vocal results. It asks 40 at a time now.

### Set Planner: Recommended Next from the recommendation engine — Kdog128/MixInKey#30

#### Fixed

- **Recommended Next** on the Set Planner only suggested tracks from the cache, with no reason. It now uses the same engine and sources as What's Next (DJ sets, Beatport charts, playlists, Last.fm, then the cache) and never suggests a track already in the set. Each pick says why, with its source badge and Tracklist/Beatport links.
- The dice steps through the picks, then looks wider for new ones. When there's nothing, the card says why instead of "No suggestions found in the cache".
- Dragging the last track's BPM in the Energy Arc asks for new suggestions once it settles, not at every step.

### Phase 5 — Perform

Kdog128/MixInKey#23 (stacked on Kdog128/MixInKey#22). Built in three passes: Perform mode (5a), the live visualizer and crowd screen (5b), guest requests, crowd reactions, the party playlist and Chill mode (5c).

#### Added

- **Perform mode:** from `/perform`, **Start Perform mode** opens your set full screen for a dark booth — now playing (cover, title, artist, BPM with tap tempo, key) and up next with its mix badge and key-shift advice, big **Back / Swap / Next** and **Off-plan** buttons with keyboard shortcuts (Space or →, ←, S, O, F; shown on screen), **Skip** and **Play next** from the running order, and **End set**. It keeps the screen awake (or tells you to turn off auto-lock), survives a reload, and Exit leaves the set running.
- **Mix cue:** a bar for the playing track with the moment to start blending into up next — earlier for an easy blend, later for a hard one — counting down, then "Mix now", then how far past the planned end you are.
- **Set time and progress:** elapsed and remaining for the set, and the set across the top in the planner's colour language (blue building, red peak, purple comedown) with "You are here".
- **Live set intelligence:** quiet chips for the peak-hour countdown on the venue's clock (a rehearsal clock on any other day), when your own peak arrives against it, and set / BPM / key fatigue from what you've actually played. A fatigue chip can look for a breather, a tempo change or a key change off-plan.
- **Off-plan pick:** the best-compatible tracks for right now from the gig's bench and pool and the recommendation engine, each with its way back into your plan; one tap puts it in as up next.
- **Your controller in Perform mode:** connect it on the launcher or in Perform mode; the deck strip shows under up next and the decks move now playing on.
- **Perform log:** every track start, skip, swap, off-plan pick and controller event is saved with its time for the post-set review. If the site's database isn't updated yet, the log is kept in your browser and uploaded later.
- **Live visualizer** in Perform mode (a panel under up next, or behind the whole dashboard; `V`): four presets — a Camelot ring that glows on the playing key, a particle field in the cover's colours, a bass-driven tunnel, and a minimal strobe-safe one — whose colours and intensity follow your set's energy curve (cool in the warm-up, hot at the peak). It listens to your **microphone or line-in** (pick the input), else the track's preview, else keeps the beat on a **BPM clock** you can tap to resync.
- **Photosensitivity-safe mode, on by default:** nothing on screen flashes more than three times a second, whatever the music does.
- **Crowd screen:** **Open crowd screen** puts the visuals on a second window for the projector or TV, synced to Perform mode, with now playing only when you choose to show it and the set's colour arc along the bottom. **Share a crowd link** (a QR) shows it on any other device — a TV's browser or a phone — read-only; New link turns the old one off. Both sides show when they're connected and reconnect by themselves.
- **Guest requests by QR:** open requests in Perform mode (the Requests tab, `R`) and guests scan the QR — on the crowd screen, in Chill mode, or on your laptop — to search and request a track, no login. Each request is **scored against what's playing and the rest of your set**, with its mix badge and the best place for it; **Accept** slots it in there (marked "Request · their name"), **Dismiss** drops it. Guests see what happened to their requests ("In the set", "Played", "Not this time"). Requests are rate-limited and strong language is turned away.
- **Crowd reactions:** guests tap 🔥 ❄️ 🙌 on the request page during the track; you see a live meter under up next ("The room is on fire"), and every tap is saved with the track for the post-set review.
- **Party playlist:** on a gig's page, **Share a party link** (with a QR) lets friends suggest tracks ahead of the night; you review them there — **Add** puts one in the pool (the pool stays at 50; the rest goes on the bench), ✕ turns it down.
- **Chill mode** for house parties and pre-games, where nobody's mixing: **Start Chill mode** on `/perform` plays the set's previews full screen with the visualizer, moves on by itself, keeps three harmonically compatible tracks queued from your pool and the recommendation engine (rolling on), shows the fits for what's playing with Play next, and takes guest requests from a QR on screen. Spotify playback is behind a flag (`NEXT_PUBLIC_SPOTIFY_PLAYBACK`) and needs a Spotify login that comes in Phase 7; until then the previews play.

#### For developers

- No migrations: Phase 1's `perform_sessions`, `perform_events`, `guest_requests` and `share_tokens` (scopes `crowd`, `requests`, `collab`) carry everything. New perform-log events `request_accepted`, `crowd_reaction`, `queued`; sessions with `mode: "chill"`.
- New dependency `uqr` 0.1.3 (QR codes; MIT, no dependencies).
- New env vars, all optional: `GUEST_FINGERPRINT_SALT` (salts the hashed guest ids rate limits use), `NEXT_PUBLIC_SPOTIFY_PLAYBACK=1` (the Spotify Web Playback SDK seam in Chill mode); the crowd screen uses Supabase Realtime when `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set (polling otherwise).
- Modules: `lib/perform/`, `lib/visualizer/`, `lib/crowd/`, `lib/requests/`, `lib/chill/`, `lib/share-tokens.ts` (each with a README or module doc); e2e `qa/e2e/perform-mode`, `crowd-screen`, `visualizer`, `guest-requests`, `party-playlist`, `chill-mode`.

### Phase 4 — Prep

Kdog128/MixInKey#22 (stacked on Kdog128/MixInKey#21).

#### Added

- **Prep**, the third stage of the cycle, in the sidebar and the phone bar (Compatibility moves into the phone's Tools sheet, first in its list). `/prep` lists every upcoming gig with its checklist at a glance.
- **Prep checklist on every gig page:** every track owned, no missing BPM or key, no red transitions left (or each one acknowledged), an export downloaded. Each item opens its fix; when all four are ticked the gig moves to **prepped**, with "Perform this set". It checks the gig's linked set, or its pool when no set is linked.
- **Exports** from the gig's Prep and the Set Planner, built in your browser: **Rekordbox XML** (a playlist in a folder named after you, with BPM, key and file paths; set your library folder, a filename pattern and your DJ name — saved for you), an **M3U8** playlist, a **CSV with every field**, and a **Beatport buy list** of what you don't own, as a page of search links or a CSV. The dialog explains how the XML gets onto a USB stick for the XDJ-XZ through Rekordbox.
- **Match your music folder:** pick it (or choose its files on browsers without folder access) and MixInKey reads the tags of every audio file **in your browser** — MP3, M4A/MP4, FLAC, WAV and AIFF tags, with the filename as a fallback (and for Ogg/Opus) — then tells you "You own 4 of 6; 2 to buy", for the set or the set and pool. Nothing is uploaded; a rescan only rereads changed files. Tracks you own keep their real file path in the exports.
- **BPM and key from your own file:** drop your copy of a track into Prep and Essentia reads its tempo and key in the browser, with progress; you choose whether it replaces a missing or low-confidence reading.
- **Tap tempo on every BPM** (pool and bench rows, set rows, track cards, Favorites, the Perform launcher, Prep): tap or press T along to the track; it compares with the listed BPM, half and double time included.
- **Waveform on hover** for any track with a preview (pool and set rows, track cards): drawn from the 30-second preview in your browser and cached, so it shows instantly next time. Keyboard focus and a tap show it too.

#### Fixed

- Text after an icon or a bold label no longer loses its space ("Adding the recs engine's picks").

#### For developers

- `lib/export/` (every format behind `exportList`, each parsed back in its tests; see `lib/export/README.md`), `lib/rekordbox/serialize.ts` (the writer Phase 12 can reuse), `lib/library/` (tag readers, filename parsing, folder scan, matcher), `lib/prep/` (the checklist and `gigs.prep`), `lib/tap-tempo.ts`, `lib/waveform.ts`, `lib/idb-store.ts`. New routes: `GET/PUT /api/export-settings`, `POST /api/gigs/[id]/pool/[trackId]/reading`; `PATCH /api/gigs/[id]` takes `prep`. No migration: Phase 1's `gigs.prep` and `taste_profiles.export_settings` columns hold it. e2e: `qa/e2e/prep.test.mjs`.

### Phase 3 — Plan

Kdog128/MixInKey#21 (stacked on Kdog128/MixInKey#15).

#### Added

- **Build a set from a gig's pool.** On the gig page, pick a length (minutes or tracks) and an arc shape: **Slow burn**, **Bangers from minute one**, **Peak in the middle**, **Around the Camelot wheel**, or **Custom** (drag five points to draw your own). MixInKey orders the pool to fit the arc with smooth mixes, keeps your locked and 🔥 tracks, avoids the same artist back to back and hits the length; you see the result against the arc, can ask for **Another take**, then **Open in the Set Planner**, where everything stays draggable and the set is linked to the gig.
- **Build a starting set** for gigs started from one seed track, with the arc picked from your vibe answers.
- **Pacing alerts** under the Energy Arc, as quiet chips: **set fatigue** (more than 15 minutes at peak energy), **BPM fatigue** (too long within ±2 BPM), **key fatigue** (too long in one area of the wheel) and, for a set linked to a gig with times, **where the peak lands** against the planned peak hour and whether the set runs past the end. Each chip has **Show me** and a suggested fix (move a calmer track in, reorder for the peak hour, or find the right track in the pool), with Undo. Thresholds are yours to change.
- **Fill the gaps.** Every rough mix in the set (Hard Transition or clashing keys) gets tracks that would bridge it, from the gig's pool and bench first, then from the recommendation engine, each with the two mix badges it makes. One click inserts it.
- **Tracks that would fit your set**, after the last track: from the gig's bench and pool and the recommendation engine, mix badge shown, Perfect Match first, whether it builds or winds down the tempo, the popularity slider, one click to add.
- **Import from Rekordbox** (Set Planner and gig page): pick your `rekordbox.xml` (it never leaves the browser), choose a playlist, and bring it into your set or a gig's pool. Every track is matched for BPM, key and artwork, with progress shown; Rekordbox's own BPM and key are kept.
- **Energy Arc, rebuilt:** a sensible BPM axis (122–127 now reads 118–136), 160 px per track with smooth horizontal scrolling and nothing cut off, **maximize** to full screen, covers ringed in the colour of the next mix, the line cool → warm or in the **colour language** (blue building, red peak, purple comedown), a visible drag handle, auto-scroll to a new track, a card with a glowing mini Camelot wheel on hover, focus or tap, and the arc following live while you drag rows.
- **Multi-factor mix badges everywhere** (Smooth Mix, Subtle Shift, Building Energy, Energy Push, Wind Down, Energy Drop, Hard Transition) from tempo change and key relation.
- 🔥/🧊 on Set Planner rows; for a set linked to a gig they also reach the gig's pool.
- Album artwork across Set Planner rows, blurred artwork behind cards, and a richer dark background.
- The Add Track search's example now mixes recently analysed tracks with the built-in examples.

#### For developers

- `lib/plan/` (auto-build's documented objective and search, pacing, gap filling, set fits; see `lib/plan/README.md`) and `lib/rekordbox/` (a streaming XML parser Phases 4 and 12 reuse). New routes: `POST /api/plan/candidates` (through `lib/recs-client.ts`), `POST /api/gigs/[id]/pool/import`, `GET /api/placeholders`. `AddToSetButton` / `addTrackToSet` are ready for bridge cards. No migrations, no new env vars.

### Phase 2 — Dig

Kdog128/MixInKey#15 (stacked on Kdog128/MixInKey#12).

#### Added

- **Brief a gig and dig its pool of 50** (`/gigs/new`). Describe the night in plain English, or start from an example (Halloween, Fourth of July, rooftop day party). Add the tracks you already want, set the **popularity slider** (underground ←→ mainstream), and optionally a theme, crowd ages and type, decades, energy range and genre chips. **Build the 50** starts live web research; every track it finds is checked against MixInKey's own BPM/key providers before it lands in the pool.
- **Seed one track** instead of writing a brief: pick a track, tap through six vibe questions (room, slot, crowd, energy, vocals, era) with big emoji buttons, check the brief they wrote, and dig.
- **Research you can watch.** Tracks stream into the gig page as they're verified, with the stage, counters and progress, a research log and research notes. Close the tab and come back: research keeps running on the server and the page picks up where it left off. Failures say exactly what happened and offer **Re-dig (keeps 🔒 + 🔥)**.
- **The pool and its bench.** Each track shows artwork (tap to play a 30-second preview), BPM and Camelot key, **energy and danceability**, and its BPM/key confidence with every source behind it. React with 🔥 (keep + more like this), 👍 (keep), 👎 (skip) or 🧊 (remove + less like this); removed tracks are replaced from the bench, which refills itself, so the pool stays at 50. Lock tracks, drag to reorder, sort four ways (current order, BPM, energy, around the Camelot wheel) and turn on **Transitions** to see a mix badge between every pair. Wildcards are marked. On phones the reactions sit in a bottom bar within thumb reach and the bench opens as a sheet.
- **Taste profile** (`/taste`, under Tools): ten quick either/or questions, retake any time, and a **What MixInKey knows about you** page with your answers and what your 🔥/🧊 taught it, with a reset button. Every new dig is tuned to it.
- **Popularity slider on search results and Recommendations**: filter toward underground or mainstream.
- Toasts that stack, in Krate's voice ("Fire. Finding more like this for the bench.").

#### Changed

- **Gigs** (`/gigs`): "Dig a new gig" with both ways in replaces the name + date form, and each gig shows its pool size or that research is running.
- Long page titles wrap to two lines instead of being cut off.

#### For developers

- Research runs as a durable job (a `research_runs` row, a worker route that continues itself, polling that resumes a stalled run) — see `lib/dig/README.md`. One add-only migration (`20261209030500_dig_research_state.sql`) on top of Phase 1's four. New env vars: `PERPLEXITY_API_KEY`, `PERPLEXITY_MODEL`, `PERPLEXITY_TIMEOUT_MS`, `DIG_DAILY_CAP_PER_VISITOR`, `DIG_DAILY_CAP_GLOBAL`, `DIG_CACHE_TTL_HOURS`, `VERCEL_AUTOMATION_BYPASS_SECRET`. Research is paused (with a clear notice) until the key is set or when a daily cap is hit.
- Mock mode digs a 50-track pool in about 20 seconds; the API contract for the Dig UI is `docs/DIG_API.md`.

### Phase 13 — Venue memory

- **Venues** (Gigs → Venues): every room you play, with its city, room size, typical crowd, usual set times and whether it's a residency. The Blue Light and Question Mark Tavern are already there. Archive a venue to hide it; its past gigs keep it.
- **What the room has taught you:** each venue learns from the gigs you've reviewed there. It shows when the night peaks, the tempo at the peak, the genres that work, the tracks that landed with the crowd, and what got iced. It updates as soon as a gig is reviewed.
- **Your read of the room** wins: set the peak BPM range, genres, what works and what to avoid yourself, and they replace what was learned.
- **Gig page → Venue:** pick where you're playing and see the venue's profile. **Start the brief from this venue** writes it at the top of the gig's brief for you to edit.
- **Tracks that fit this room:** recommendations that mix out of the track that landed best there, with tracks iced at the venue left out and the room's peak tempo first.
- **Learns from Perform mode:** the tracks it logs and the crowd's 🔥 🙌 ❄️ taps feed the venue's profile once the gig is reviewed. When nothing fits the room, Tracks that fit this room says why.
- Needs the `20261209060000_venues.sql` database update. Until it's applied, the Venue card says so and gigs work as before.

### Phase 14 — Public gigs feed for your DJ site

- **Public gigs feed** (Gigs page): turn it on under the name you play as, and get two links. One is JSON for your DJ site; the other is a calendar (iCal) fans can subscribe to in Google, Apple or Outlook calendars. Only gigs you make public are in it.
- **Per gig** (gig page → Public feed): tick "Show this gig on my public feed" and choose what the public sees. That's the venue (your venue notes stay private), a flyer link, whether to show set times or the date only, and after the show a tracklist link. When MixInKey's shareable tracklist page arrives (Phase 6), a shared tracklist is attached automatically. A preview line shows exactly what your site will show.
- **Copy Lovable prompt** fills your feed links into a ready-to-paste prompt that adds a Gigs section to a Lovable site (kyn-gigs.lovable.app): upcoming gigs, past sets with tracklists, and a subscribe link. Also in `docs/DJ_SITE_SYNC.md`.
- **New links** replaces both URLs if one leaks; **Turn off** stops them. The feed is cached for 5 minutes, open to any site (CORS), and kept out of search engines.
- Needs the `20261209050000_gig_feed.sql` database update. Until it's applied, the feed cards say so and gigs work as before.

### Phase 1 — Foundations

Kdog128/MixInKey#12.

#### Added

- **Navigation around the DJ set cycle.** The sidebar now leads with the cycle (**Dig**, **Plan**, **Perform**), then the tools (Compatibility, Favorites, Recommendations, History). On phones the bar holds Dig · Plan · Perform · Mix plus a **Tools** sheet with the rest. Prep and Review join the nav when they're built.
- **Gigs** (`/gigs`). Name a gig, give it a date, start/peak/end times, venue and vibe notes and a brief, and link one of your saved sets as its set. Each gig shows where it is in **Dig → Plan → Prep → Perform → Review**; linking a set moves it from Dig to Plan, and you can set the stage by hand. Gigs need a database update (see Migrations in the PR); until it's applied the page says so and everything else keeps working.
- **Perform** (`/perform`). Pick your working set, a gig or a saved set, connect your controller, and **Live sync** follows the set, with the running order showing what's playing and what's next. Full-screen Perform mode will open from here later.
- **A real 404 page** in the app's style, with links back into the app. The old one was black text on the dark background.

#### Changed

- **Live sync moved from the Set Planner to Perform.** The Set Planner has a **Perform this set →** button instead, which opens Perform with the set you're working on.

#### For developers

- Database migrations for gigs and the tables later phases need (pool, bench, reactions, taste profile, research runs, perform sessions and events, guest requests, share tokens), with row-level security per visitor; `pnpm test:db` checks them on a throwaway local Postgres.
- One shared track type and normalizer (`lib/track.ts`) behind favorites, the Set Planner and search; saved favorites and sets load exactly as before.
- `pnpm test:e2e` starts the app in mock mode by itself; `pnpm typecheck` and `pnpm test:coverage` are new.

### Live APIs centered on Compatibility — Kdog128/MixInKey#29

#### Changed

- On the Compatibility results, the Live APIs badges and stack line are centered, like the Live APIs strip on every other page.

### What's Next: quality bar, DJ sets and Beatport — Kdog128/MixInKey#9

#### Added

- **Played in sets:** tracks DJs played next to Track 2 in real sets, found with low-volume web research on 1001Tracklists and similar public sites (no pages behind logins, results cached for 7+ days). Played right after it counts most, then right before, then nearby; recent sets and better-known DJs count more. Each pick links back to its source tracklist.
- **Add a DJ set tracklist** under What's Next: paste a 1001Tracklists, YouTube or SoundCloud link, or the tracklist itself, and it feeds the same source.
- **Beatport chart:** tracks that share a Beatport genre or DJ chart with Track 2 get a boost, and the reason names the chart ("On Mara Vey's April chart with …"). Picks show their Beatport release, record label and a Beatport link.
- What's Next rows show where each pick came from as a badge: Played in sets, Beatport chart, Your playlists, Playlists, Last.fm or Your cache.
- Web research needs `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY` and a new migration (`dj_sets`, `recs_research_cache`, `recs_ai_usage`; file only, not applied). On Vercel it stays off until the migration is applied, so the daily cap holds across instances. Without them What's Next works as before.

#### Changed

- What's Next holds every pick to a style bar: a shared specific genre, a similar artist, or co-occurrence chosen by people (DJ sets, your playlists, Last.fm listeners). Broad tags like "electronic" don't count. Picks rank by style, then key, then BPM, and must clear a minimum quality score; the card shows fewer picks or says why instead of padding.
- The reason line says why a pick fits ("Tech House, like “DON'T BELIEVE IT”", "Kilo Harbor is close to John Summit's sound"); where it came from moved to the badge.

#### Fixed

- What's Next suggested Radiohead, a radio-stream upload and Track 1 itself for "DON'T BELIEVE IT". It now excludes both tracks of the pair and every song inside a mashup, filters radio rips, stream uploads, catalogue-coded uploads and DJ-mix cuts, prefers the original or extended release, and cleans display titles.
- Broken cover art in What's Next falls back to the placeholder.

### Phase 18 — RMX this set

- **RMX this set** on the Set Planner, under the track list: where a key shift, an edit or a mashup would make your set better, best first.
  - **Clash rescue:** a clashing transition gets the smallest key shift that fixes it, or the incoming vocal over the outgoing instrumental in the Studio.
  - **Energy lift:** after 4+ tracks at the same tempo and key, an energy move by key shift (e.g. a +2 jump), or a drum-only intro to punch in.
  - **Extended edit** for radio edits (under 4½ minutes), **Trim** for tracks over 8 minutes, and up to 3 **Mashup drops** for neighbours in the same key and tempo.
- **Prep checklist:** **Got it** or **Mark prepped**, dismiss and restore, and an "n to prep · n done" counter, remembered in this browser.
- **Open in Studio:** the Studio opens with the task. It shows which of your files goes on which deck and warns if a file's BPM or key doesn't match the set. One button applies the edit. The link carries names, BPM and key only, never audio.
- **Studio re-edits:** **Roll into the drop** (quantized 1-beat and ½-beat loop rolls before the drop) and an **echo-out ending** (a 2-bar echo tail on the vocal or the whole mix). Both are printed into the WAV.

### Phase 17 — Studio: mashups and re-edits in the browser

- **New Studio page.** Pick two tracks you own. Everything runs in the browser; nothing is uploaded.
- **Stem separation** into vocals, drums, bass and other with Meta's HTDemucs v4 (MIT). WebGPU on a real GPU, multi-threaded WASM otherwise, with progress shown. The 172 MB model is downloaded once and checked against its SHA-256; stems are cached in the browser.
- **Mashup editor:** track A's vocal over track B's instrumental, stretched to B's tempo and pitched into B's key with formants kept. Drag or arrow-key the vocal along B's bars, nudge in 10 ms steps, pick sections, loop-preview and export.
- **Re-edits:** intro +16 or outro +16, a 16-bar drum-only intro, radio → extended, and a long breakdown cut down to 8 bars, all on the bar grid, with an arrangement strip.
- **Ideas:** where the vocal should land and which edits help. From Claude when `ANTHROPIC_API_KEY` is set, otherwise rule-based. Only bars, sections, BPM and key are sent, never audio, and nothing changes until you press Apply.
- **Export:** 24-bit WAV named with BPM and key (`… (MixInKey Mashup) [124 BPM 8A].wav`) and tagged for Rekordbox.
- BPM and key detection is editable, and bar 1 can be moved by a beat.
- The mobile nav now fits six items. `docs/STUDIO.md` covers licences, measured processing times and limits.

### Compatibility dashboard

- **Compatibility:** the two-track result is now a dashboard that fits about one screen instead of one long column. At 1440×900 a compatible pair is 1132 px tall (was 2409) and a clashing pair 1221 px (was 2988).
- A slim header stays at the top while you scroll. It shows both tracks (artwork, title, BPM, key), with **Add to Set** under each title. The "Added … to set" message appears there too.
- The top row has the verdict on the left: a smaller score ring, the key relationship, the mixing tip and the score weighting, with **Key Shift** below them. The Camelot wheel is on the right.
- **Track Comparison** is now a table: Factor | Track 1 | Track 2 | Match. BPM and key are always visible. **More factors** (duration, release date, popularity) and **Genres** (genre match and the full artist genres) are folded rows. **What's Next** and **Bridge Tracks** are compact lists next to the table. **Live APIs** is a single line at the bottom.
- Every section can be collapsed or expanded from its header, by mouse or keyboard. A collapsed header shows a one-line summary, e.g. "More factors · Duration divergent · Release, popularity compatible", and a colored dot when it holds a warning. **Expand all**, **Collapse all** and **Reset layout** sit in the header. Your choices are remembered in this browser.
- Defaults: the verdict, BPM and key, What's Next or Bridge Tracks, and the wheel (on desktop) start open. Key Shift opens by itself only when the keys clash. More factors, Genres, Live APIs, the score weighting and the wheel (on phones) start collapsed.
- Tablets get two columns wherever they fit. Phones get **Overview | Details | Next** tabs (arrow keys move between them) instead of one long scroll.

### Phase 10 — Controller sync (Live sync)

- **Live sync** in the Set Planner (a new header button): connect a DJ controller over Web MIDI (Chrome/Edge), and now playing and up next follow the decks. Back and Next always override it.
- **DDJ-400 built in**, from Pioneer's MIDI message list: PLAY, CUE, LOAD, channel faders and crossfader. **Read positions** asks the DDJ-400 for its fader positions over SysEx.
- **Learn mode** for any other controller (including the XDJ-XZ in controller mode): nine controls, saved in the browser, with a live MIDI monitor.
- **Deck strip:** both decks with a LIVE badge, play state and level; the crossfader position; and a confidence score that drops mid-blend, with unread faders, or when a deck overruns its track.
- **Session log** with exact times for loads, track starts and stops, blend start and end, and now-playing changes, as `PerformEvent`s ready for `perform_events`.
- `docs/CONTROLLERS.md` covers browser and OS limits, the DDJ-400 map, and what works on the XDJ-XZ and what needs Pro DJ Link.

### Phase 0 — Baseline audit, mock mode and QA tooling

Kdog128/MixInKey#2. No new features for DJs yet; this makes the app runnable and testable without any API keys.

#### Added

- **Mock mode.** `pnpm dev:mock` (or `pnpm build && pnpm start:mock`) runs the whole app with no API keys, no network and no Supabase project. Search, Compatibility, What's Next, Recommendations, History, Favorites, the Set Planner, the artwork mosaic and the preview → Essentia fallback all work on a ~100-track invented house / UK garage / Afro house catalog. Each new visitor starts with demo favorites, saved sets and history. Covers and 30-second previews are generated at runtime; no media is committed.
  - Every external provider (Spotify, iTunes, ReccoBeats, GetSongBPM, SoundNet, MusicBrainz, AcousticBrainz, Last.fm, Deezer) gets responses shaped like the real API, so the real parsing code runs. Any other host is refused.
  - In mock mode the server always uses an in-memory database, even if Supabase keys are set, so it can never write to production.
  - `MOCK_FAIL=<provider>[:status|timeout],…` (or `all`) makes providers fail with realistic 429/5xx/timeouts, for testing error states. `MOCK_SEED=demo|cache|0`, `MOCK_LATENCY=<factor>`, `MOCK_LOG=1`, `MOCK_DB_FILE=<path>` and `MOCK_NOW=<ISO time>` control the seed data, speed, logging, persistence and clock.
- **Linting:** `pnpm lint` now works (ESLint 9 with `eslint-config-next`; it failed before because ESLint wasn't installed).
- **Tests:** `pnpm test` (Vitest) covers the mock database, the demo seed and every mocked provider.
- **QA tooling:** `qa/run-capture.sh --phase=<phase> [--pairs]` builds the app, starts it in mock mode, walks every page in Playwright on desktop and mobile, records the browser console, and can shoot labeled before/after screenshot pairs against the base branch.
- **Docs:** `qa/BASELINE.md` (baseline audit and top 10 issues), `qa/KRATE_SPEC.md` (Krate teardown), `qa/ROADMAP_COVERAGE.md`, `qa/IDEAS.md` and `qa/reports/phase-0.md`.

#### Changed

- The artwork mosaic also accepts same-origin cover paths, not only `http(s)://` URLs.

### Phase 11 — Key-shift suggestions

- **Compatibility:** a new **Key Shift** card under the Mixing Tip. When two keys clash, it names the smallest pitch shift (key lock on) that makes them mix, e.g. "Shift Track 2 +1 semitone, then 4A → 5A is an energy boost." It also shows what the same move costs on the pitch fader with key lock off (percent, resulting BPM and the DDJ-400/XDJ-XZ tempo range it needs) and how far a key-lock-off beatmatch drags the key on its own.
- **Energy moves** (optional, behind a toggle on the Key Shift card): +1 boost, +2 jump, +7 lift, −1 cool and −2 drop, each with the shift that lands Track 2 there.
- **Set Planner:** a clashing transition gets a "Shift −1 → 9A" chip under its mix badge (full advice on hover or keyboard focus); on phones the advice shows as a line under the row.
- Shifts are capped at ±3 semitones; past that the card says to use a bridge track instead.

### What's Next fix — Kdog128/MixInKey#3 (merged to `main`)

#### Added

- What's Next uses playlist co-occurrence ("people who played X also played Y"): tracks placed near Track 2 in user-made public playlists, from Spotify when the app may read them and from Deezer otherwise. Scans are cached in a new `playlist_scan_cache` table (migration in `supabase/migrations/`, not applied).
- When Spotify is connected, What's Next uses tracks next to Track 2 in the DJ's own playlists first. Connecting now also asks for `playlist-read-private`.
- `qa/SPOTIFY_ACCESS.md`: what the Spotify Web API still allows, and `scripts/check-spotify-access.mjs` to probe the app's credentials.
- What's Next falls back through Last.fm similar tracks → Last.fm similar artists' top tracks → the MixInKey cache, and labels each pick with a one-line reason.
- DJ-mix segment and mashup detection ("- Mixed", "(DJ Mix)" albums, "Title A / Title B"): lookups use the original songs, every credited artist's genres, and BPM/key is flagged as approximate.
- "Try other sources" on an empty What's Next card, and re-rolls that exclude tracks you've already seen.
- Vitest test suite (`pnpm test`) and `pnpm dev:mock` (`MOCK_APIS=1`) for the recommendation engine.

#### Changed

- Every recommendation call to Spotify shares one guard: 5 in flight, a rolling budget of `SPOTIFY_RECS_BUDGET` per 30 s (default 60) that skips rather than queues, and a pause after any 429.
- Last.fm lookups straighten curly quotes, strip mix/edit/feat suffixes, use the lead credited artist, send `autocorrect=1`, and time out after 8 seconds.
- Recommendation searches on Spotify run at most 5 at a time, back off on 429 with `Retry-After`, and pause while Spotify is rate-limiting.
- What's Next only suggests tracks with a known BPM and key that mix from Track 2 (±10% tempo or half/double time).

#### Fixed

- What's Next showed a bare "No suggestions found" for new releases like "DON'T BELIEVE IT" (John Summit, Absolutely). It now finds suggestions through similar artists, or says why there are none.
