# Krate teardown: spec of the reference build and how it maps onto MixInKey

Phase 0, item 4. Source: the compiled Krate build at `/home/murmur/krate-ref/` (`index.html`, `assets/index-3YwK-Cje.js` ~900 KB minified, `assets/index-B5vm3bmN.css`). I pretty-printed it with Prettier (47,560 lines), read every app component, grepped every string, and served it statically with Playwright. Playwright intercepted `/api/*` and answered with fixtures I inferred from the client code, so I could reach every screen. There is no server code, so anything the server decides is inferred.

**Provenance legend** (used throughout):
- **[V]** = verified from the bundle: I read it in the client code, or saw it in the served build.
- **[I]** = inferred. It's server behaviour, or a value the client only passes through. Treat it as a design suggestion, not as Krate fact.
- **[F]** = fixture content in a reference screenshot (track names, BPMs, log lines, server error text). I made it up so the UI could render. It's not Krate data.

**Reference screenshots are internal build reference only** and never go into the repo. They live in `/home/murmur/workspace/cycle-build/krate/screenshots/`, with one-line captions in `captions.md`. This spec stands on its own in text: every screen, state and copy string is written out here. Filenames appear only as short "(ref: NN-name.png)" pointers.

---

## 1. Overview

Krate is a single-user gig-research tool built in Perplexity Computer. **[V]** Page title: "Krate — playlist pools for DJ KYN". Meta description: "Krate researches a 50-track pool for any gig brief: BPM, Camelot key, energy, previews and sources."

The core loop: **[V]**
1. Take a **10-question taste quiz** (shown on first launch until all 10 are answered).
2. Write a **plain-English brief** with optional settings and press **"Build the 50"**.
3. The server runs **live web research** ("Three parallel web searches, then every candidate is checked against Beatport and friends for BPM and key"). The gig page **polls** the server, and tracks appear as they're verified, alongside a research log.
4. Curate the **pool of 50** with 4 reactions, locks, drag-reorder, 3 sorts, 30-second previews and transition badges. A **bench** ("Might also work") supplies replacements, so the pool stays at 50.
5. Export (Rekordbox XML, CSV, M3U8, Beatport buy list), share a read-only link, and use **post-gig mode** after the gig to mark what was played and how it landed. That feeds the taste profile.
6. The **Taste page** ("What Krate knows about you") shows quiz answers, learned signals, Rekordbox export settings, the PIN, and backup/restore.

### 1.1 Tech facts from the bundle [V]
- Vite + React SPA. **wouter** with **hash routing**: `window.location.hash || (window.location.hash = "#/")`.
- **TanStack Query** for all server state. Defaults: `staleTime: Infinity`, `refetchOnWindowFocus: false`, `retry: false`, with per-query overrides (see §4).
- shadcn/Radix UI (tooltip, popover, dropdown-menu, select, slider, switch, toast), **dnd-kit** for drag and drop, lucide icons.
- The **Drizzle ORM SQLite schema leaked into the client bundle** (`sqliteTable("profile" | "gigs" | "tracks")` plus `createInsertSchema(gigs).pick({title, brief, settings})`). This gives exact column names and defaults (§5).
- **API base is the relative prefix `port/5000`** (`const Od = "port/5000"`, `Ki = p => Od + p`). Every call is `fetch("port/5000/api/...")`, relative to the document. That's the Perplexity Computer port proxy. Served from `/`, calls go to `/port/5000/api/...`.
- **No `localStorage`, `sessionStorage`, IndexedDB, cookies API, EventSource, WebSocket or BroadcastChannel** in the app code. The only clipboard use is the share link.
- The auth token lives in a module variable (`let Vg = ""`), is sent as the header **`x-krate-token`**, and is appended as `?t=<token>` to download links. **[I]** Because the token isn't persisted, a page reload would lose it. The server most likely also sets a session cookie; the client code can't confirm this.
- Fonts: Clash Display (display), Satoshi (body), JetBrains Mono (mono), from fontshare and Google Fonts. Dark-only theme: background `246 18% 5%`, card `246 14% 8%`, primary **neon lime `78 100% 56%`**, plus neon magenta `325 100% 58%`, cyan `187 100% 55%`, amber `42 100% 60%` and violet `265 90% 65%`. A subtle violet/magenta radial gradient sits on `body`. Animations: `krate-in` (fade + 6 px rise, 0.35 s) and `krate-pulse` (1.6 s). Both are disabled under `prefers-reduced-motion`.
- `index.html` also carries a Perplexity "inline edit" iframe helper (`data-pplx-inline-edit`). That's platform code, not Krate. Ignore it.

---

## 2. Routes [V]

| Hash route | Component | Purpose | Auth gate |
| --- | --- | --- | --- |
| `#/` | Home | Taste quiz if fewer than 10 answers, otherwise the brief composer plus "Recent gigs" | yes |
| `#/gigs` | Gig list | "All gigs" library | yes |
| `#/gig/:id` | Gig page | Research progress, pool, bench, exports, share, post-gig | yes |
| `#/s/:token` | Share view | Read-only pool | **no** (the gate skips paths starting with `/s/`) |
| `#/profile` | Taste page | "What Krate knows about you", export settings, PIN, backup | yes |
| anything else | 404 | Leftover scaffold page | yes |

Nav (header) **[V]**: brand "KRATE." (lime dot) → `/`. Links: **"New gig"** (`/`, Plus icon), **"Gigs"** (`/gigs`, active on any `/gig…` path), **"Taste"** (`/profile`). Labels are hidden below `sm`, so only icons show on mobile. On the right: a status dot plus **"Live research on"** (lime glow), **"Checking research"** (while `/api/health` loads) or **"Research key missing"** (red dot), followed by the hard-coded **"· DJ KYN"** (md+ only). This is a literal string; it doesn't come from the profile's `djName`.

---

## 3. Screen-by-screen inventory

### 3.1 Auth gate and app boot [V]

On boot the app fetches `GET /api/auth/status` (query key `auth-status`, `retry: 3`, backoff `min(1000·2^n, 6000)` ms, `staleTime` 60 s). It's skipped on `/s/…`.

| State | Copy | Ref |
| --- | --- | --- |
| Loading (no data yet) | "Loading…" (centred, muted) | (ref: 01-no-server-loading.png) |
| Error (no data after retries, about 7 s) | "Krate couldn't reach the server." + button **"Try again"** | (ref: 02-no-server-error.png) |
| `setup: false` | PIN setup card (below) | (ref: 04-pin-setup-record-only.png) |
| `setup: true, authed: false` | PIN login card (below) | (ref: 05-pin-login-record-only.png) |
| `setup && authed` | App | — |

With no server at all (static hosting), every gated route ends on "Krate couldn't reach the server." The share route skips the gate and shows "This share link is not valid." (ref: 03-no-server-share-link-mobile.png)

**PIN gate. Recorded for completeness; MixInKey will NOT build it** (per the brief: use `client_id` scoping and read-only share tokens). Card: lock icon + "Krate." Copy: setup = "First launch. Set the PIN that unlocks this app; only you should know it."; login = "Enter your PIN to open your crate." Fields: "PIN" (+ "Confirm" on setup). Input is numeric, masked and limited to 10 digits. Validation: "Use 4–10 digits." / "PINs don't match." / server `message` / "Error {status}" / "Something went wrong". Button: **"Set PIN & enter"** / **"Unlock"** ("…" while pending). Any 401 from any call clears the token and fires `krate:unauthorized`, which drops the app back to the login card.

### 3.2 Taste quiz (onboarding / retake) [V]

It appears on `#/` whenever `profile.answers` has fewer than 10 keys, and on `#/profile` after pressing **Retake** (pre-filled with the previous answers).

- Eyebrow: "Taste profile · {n} / 10". H1: "Ten quick calls." / "Then every pool is tuned to you." Sub: "Answer with your gut. You can retake this any time from the Taste page, and your reactions keep refining it."
- A progress bar of width `(index + (answered ? 1 : 0)) / 10`.
- Each question is a prompt (H2) and **2 big cards**. Card A is labelled "This", card B "Or that". Each shows the option label and up to 3 tags joined by " · ". The selected card gets a lime border and glow.
- Clicking a card records `{[qid]: "a"|"b"}` and advances after 140 ms. On the last question it calls `PUT /api/profile {answers}`; on success it refetches the profile and shows the brief composer.
- **"Back"** (ghost, disabled on Q1). While saving: "Saving your profile…". On error: "Could not save. Try again."

States captured:
- **Q1/10** "Peak-time weapon of choice?": nothing selected, empty progress bar, "Back" disabled (ref: 06-quiz-step-01.png).
- **Q6/10** "Home tempo?" with card A hovered (the card lightens); the progress bar is half full (ref: 07-quiz-step-06-hover.png).
- **Q10/10, saving**: "Slow burn, long arc" selected (lime border, lime tint, glow). "Saving your profile…" sits right-aligned on the Back row (ref: 08-quiz-saving.png).
- **Q10/10, save failed**: "Could not save. Try again." in red in the same spot (ref: 09-quiz-save-error.png).
- **Mobile**: the two cards stack vertically and the header nav shows icons only (ref: 10-quiz-mobile.png).
- **Retake** from the Taste page: starts again at 1/10 with the previous answer pre-selected; the bar shows 10% (ref: 63-quiz-retake-prefilled.png).

The questions, options and tags are in §8.

### 3.3 New gig: brief composer (`#/`) [V]

Layout: a two-column grid on `lg` (`1fr 320px`). On the left: eyebrow **"New gig"**, H1 **"Describe the night." / "Krate digs the 50."**, sub "Fresh web research every time: Beatport edits, mainstream originals, BPM and Camelot with sources. You curate, you play." On the right: the **"Recent gigs"** aside with an **"All →"** link to `/gigs`, up to 6 compact gig cards, a skeleton while loading, and the empty copy "No gigs yet. Your first pool shows up here."

The composer card, top to bottom:
1. Label **"The brief"**, then a borderless textarea (min 140 px, `text-lg/xl`). Placeholder: *"Describe the gig in plain English: the room, the crowd, the vibe, tracks you already know you want…"*
2. Link button **"Use the Halloween example"** fills the textarea with:
   > I'm DJing a Halloween house party this Saturday for an EDM crowd. I want Halloween-themed tracks, EDM throwbacks, and big old-school house party energy — think Project X. Include Thriller and Ghostbusters (ideally house/EDM edits), Heads Will Roll (A-Trak remix), Reload, Five More Hours, and Take Over Control.
   It's followed by a "·" and the input *"Gig name (optional)"*.
3. Toggle row **"Optional settings"** (chevron; **open by default**). On the right, a mono summary of the settings: theme · crowd type · `18–35` · `70s–20s` · `N genres` · `E4–9`, or **"none set"**.
4. The settings grid (2 columns on md):
   - **"Theme / holiday"**: single-select chips (Halloween, New Year's Eve, Christmas, Pride, Fourth of July, Valentine's, St. Patrick's, Birthday, Y2K, 80s, 90s, Throwback, Summer, No theme). Clicking the active chip clears it. Below them, the input *"or type your own theme"* (the custom text wins over the chip).
   - **"Crowd"**: hint "any age", or "{min} – {max}" (with "+" when max is 60). A range slider 18–60, step 1, and a select *"Crowd type"*: House party, Club, Festival, Wedding, Corporate, Bar / lounge, College, Rooftop / day party.
   - **"Decades"**: hint "any era" / "{min}s – {max}s". Range slider 1970–2020, step 10. Tick labels 70s 80s 90s 00s 10s 20s.
   - **"Energy range"**: hint "full range" / "{min} → {max} / 10". Range slider 1–10, ticks "warm-up" … "peak".
   - **"Genre / style chips"** (full width): multi-select. Hint "{n} picked". Chips: House, Tech House, Big Room, Electro House, Progressive, Bass House, Future House, Trap, Dubstep, Drum & Bass, Disco / Nu-Disco, Hip-Hop Edits, Pop Remixes, Afro House, Latin, Techno, Trance, Classics.
5. Footer: a large button **"Build the 50"** (sparkles icon; **"Starting research…"** while pending). Help text: "Live web research with Perplexity. Takes about 1–3 minutes; tracks appear as they're verified." If `/api/health.ai === false`, a red line: **"The server has no Perplexity API key, so research is disabled."** If creation fails, the raw error text appears in red (format `"{status}: {response body}"`; see the quirks in §13).

The button is enabled only when `brief.trim().length >= 5 && !pending && health.ai !== false`.

**Payload** `POST /api/gigs` `{ title, brief, settings }`. `settings` only includes the fields the user touched (a slider counts only once moved):
```ts
{ theme?: string; ageMin?: number; ageMax?: number; crowdType?: string;
  decadeMin?: number; decadeMax?: number; genres?: string[];
  energyMin?: number; energyMax?: number }
```
On success it navigates to `#/gig/{id}`.

**Auto-title** when the gig name is blank. Take the first sentence of the brief (split on `.!?\n`), strip a leading `I'm djing|playing|doing a|an|the`, and strip a trailing ` for …`. If the result is 4–60 characters, use it. Otherwise use `"{theme} gig"`, or the first 50 characters. Capitalise the first letter. Observed in the run:
- The Halloween example gives "Halloween house party this Saturday" (ref: 19-new-gig-streaming-in.png).
- "Warehouse after-hours, 300 people, deep tech and minimal, peak at 3am." has a 70-character first sentence and no theme, so it gives "Warehouse after-hours, 300 people, deep tech and m", cut mid-word. MixInKey should cut at a word boundary.

States captured:
- **Empty composer**: "Optional settings" open with the summary "none set", all chips idle, sliders at full range with the hints "any age" / "any era" / "full range". "Build the 50" is disabled because the brief is under 5 characters. The Recent gigs aside shows one card per status: "Researching", "Failed", "50 in pool", "Played 5 of 6" (ref: 11-brief-empty.png).
- **Crowd type select open**: the 8 options in a popover, with the hovered option filled magenta (ref: 12-brief-crowd-type-open.png).
- **Every setting set**:
  - "Halloween" chip filled lime, crowd hint "18 – 35" with "House party" selected, energy hint "4 → 9 / 10".
  - Three genre chips filled ("3 picked").
  - Summary "HALLOWEEN · HOUSE PARTY · 18–35 · 3 GENRES · E4–9".
  - (ref: 13-brief-filled.png, full page)
- **Settings collapsed**: only the toggle row with its summary remains above the Build button (ref: 14-brief-settings-collapsed.png).
- **Creating**: the button dims and reads "Starting research…" (ref: 15-brief-starting-research.png).
- **Create error**: a red line under the help text holding the raw server reply, e.g. `429: {"message":"Daily research limit reached. Try again tomorrow."}` (that message is fixture text) (ref: 16-brief-create-error.png).
- **No research key + no gigs**:
  - Header dot red with "Research key missing"; "Build the 50" disabled.
  - Red line "The server has no Perplexity API key, so research is disabled."
  - The aside reads "No gigs yet. Your first pool shows up here."
  - (ref: 17-brief-no-key-no-gigs.png, full page)
- **Mobile**: a single column; nav icons only. The Recent gigs aside follows below the composer (ref: 18-brief-mobile.png).

### 3.4 Gig list (`#/gigs`) and gig cards [V]

Eyebrow "Library", H1 "All gigs", a responsive grid (1/2/3 columns). Empty: "Nothing saved yet. **Start a brief →**". Loading: a skeleton. It polls every 3 s while any gig is generating (§4.2).

Gig card: title (display font), the brief clamped to 2 lines (hidden in compact mode on Home), then a mono meta row:
- status: **"Researching"** (lime, pulsing) if `generating || status==="generating"`; **"Played {playedCount} of {poolCount}"** (cyan) if `status==="played"`; **"Failed"** (red) if `status==="error"`; otherwise **"{poolCount} in pool"**
- the date (`Oct 25`) and a theme badge.

On hover, an arrow icon and a trash button appear (`aria-label "Delete gig"`). Delete asks the native `confirm('Delete "{title}"? This cannot be undone.')` and then calls `DELETE /api/gigs/:id`.

States captured:
- The list with all four status labels. The hovered card shows a faint lime border, an ↗ arrow top-right and a trash icon bottom-right (ref: 20-gigs-list.png).
- The empty state (ref: 21-gigs-list-empty.png).
- Mobile, as a single column (ref: 22-gigs-list-mobile.png).

### 3.5 Gig page (`#/gig/:id`): research, pool, bench [V]

The wide layout is max 1600 px. Its anatomy follows.

**Header.**
- Meta line: `{theme || "Gig"} · {crowdType} · {ageMin}–{ageMax} · energy {min}→{max} · {Mon D}`. Decades and genres are not shown.
- H1: the title. Under it, the brief clamped to 2 lines (full text in `title`).

**Toolbar.**
- **"Post-gig"** switch (`aria-label "Post-gig mode"`). It turns on automatically when `status === "played"`.
- **"Transitions"** switch (`aria-label "Show transition badges"`). It defaults to `gig.ordered`. Turning it on when the gig isn't ordered sends `PATCH {ordered:true}`.
- **"Sort ▾"** menu, labelled "Order the pool": **"By BPM, low to high"**, **"By energy, warm-up to peak"**, **"Around the Camelot wheel"**.
- **"Export ▾"** menu (§9).
- **"Share"** (primary; §10).

**Status bar.**
- Icon: a spinner while generating, a cyan spinning refresh icon while `refilling`, otherwise a lime dot.
- Stage text: generating → `stage || "Researching…"` (pulsing); refilling → `stage`; error → **"Research failed. Try again."**; otherwise **"Pool ready"**.
- Counters: **"{n}/50 pool · {b} bench · {s} ✨ · {f} 🔥 · {l} locked"**.
- Right side: **"Research log"** / **"Hide"** toggles a `<pre>` (max 12 rem, scrolls) holding `log.join("\n")` or "No log yet.". **"Re-dig (keeps 🔒 + 🔥)"** is hidden while generating.

**Post-gig banner** (when on): "**Post-gig mode.** Mark what you actually played and how it landed. 🔥 and 👎 feed your taste profile for the next brief. {n} marked played."

**Pool column** (`aria-label "Track pool"`):
- Empty and generating: spinner, **"Digging…"**, then "Three parallel web searches, then every candidate is checked against Beatport and friends for BPM and key. Tracks land here as they are verified."
- Empty and not generating: **"Nothing verified. Check the research log, then re-dig."**
- Rows are a dnd-kit sortable list. With transitions on, a badge sits between each pair of rows (§7).
- While generating with a partial pool, `min(4, 50 − n)` skeleton rows follow the list.

**Bench column** (`aria-label "Might also work"`, sticky, 340 px):
- H2 **"Might also work"**, the count, and a spinner while refilling. Sub: "Drag into the pool or tap +. Replacements come from here, ranked by your 🔥 and 🧊."
- A scroll list (max 70vh). Empty: **"Filling…"** (generating or refilling) or **"Empty. React to a few tracks and the bench refills."**
- Below it, a collapsible `<details>` **"Research notes"** (server text, shown if present).
- On mobile the bench is hidden behind a floating pill **"Bench ({n})"** / **"Hide bench"**.

**Player bar** (fixed at the bottom while a preview is loaded):
- A play/pause circle (`aria-label "Play"/"Pause"`) and "Artist — Title (Mix)".
- A mono line: **"30s preview · {provider} · {bpm} BPM · {camelot} ({key name})"**. Providers are renamed: `itunes` → "apple music", `itunes-original` → "apple (original version)".
- A progress bar and a stop ✕ (`aria-label "Stop"`).

**Error, loading and not-found states.**
- No data yet: a skeleton title plus 8 skeleton rows.
- 404 (or a non-numeric id): "Gig not found. **Back to briefs →**".
- Any other error with no cached data: "Krate couldn't reach the server for a moment. Your gig is safe; research keeps running on the server." + **"Try again"** + "Open the gig list →".

Research and error states captured. Stage and log wording is fixture text: Krate's real server strings are unknown.
- **Loading**: a skeleton title bar plus 8 skeleton rows; the nav is already rendered (ref: 23-gig-loading.png).
- **Research just started (0/50)**:
  - Status bar: spinner + stage + "0/50 pool · 0 bench · 0 ✨ · 0 🔥 · 0 locked", with the log open.
  - The pool area shows the dashed "Digging…" panel with the three-searches copy; the bench shows "Filling…".
  - (ref: 24-gig-digging.png)
- **Research in progress (14/50)**: the stage line updates on each poll, one log line per verified track, and rows appear in order with skeleton rows under the last one (ref: 25-gig-streaming-log.png). I reached the same state by submitting the Halloween example from the brief screen. The gig got the auto-title "Halloween house party this Saturday", and the header meta shows "GIG · {date}" because no theme was picked (ref: 19-new-gig-streaming-in.png).
- **Failed / nothing verified**:
  - A lime dot with "Research failed. Try again." and "Re-dig (keeps 🔒 + 🔥)" visible.
  - The log shows the failure lines. The pool area reads "Nothing verified. Check the research log, then re-dig."; the bench reads "Empty. React to a few tracks and the bench refills."
  - (ref: 27-gig-nothing-verified.png)
- **Not found** (ref: 28-gig-not-found.png) and **server unreachable after retries** (ref: 29-gig-server-unreachable.png): centred copy as quoted above, with the nav still visible.
- **Re-dig in progress**: the status bar goes back to a spinner + stage, the existing 50 rows stay visible and usable, and the Re-dig button is hidden (ref: 48-redig-in-progress.png).

Finished pool and controls:

Finished-pool states captured:
- **Pool ready**:
  - Status bar "Pool ready · 50/50 pool · 12 bench · 5 ✨ · 2 🔥 · 2 locked".
  - Locked rows have a lime border and a lime closed-lock icon, with 👎/🧊 dimmed. The active 🔥 is a magenta-filled square.
  - The sticky bench on the right shows cards with "+ Pool".
  - (ref: 30-pool-ready.png)
- **Transitions on**: a small uppercase mono pill sits centred between each pair of rows, e.g. "9A → 2B · +2 BPM · KEY CLASH" and "4A → 6A · +0 BPM · +2 ENERGY JUMP". The pills are uncolored (ref: 31-pool-transitions-on.png).
- **Sort menu** open under "Sort", headed "ORDER THE POOL" (ref: 32-pool-sort-menu.png). After "By energy, warm-up to peak" the rows reorder, and a track without a preview shows a speaker-off icon in place of play (ref: 33-pool-sorted-by-energy.png).
- **Export menu** open, headed "CURRENT POOL ORDER". The "Rekordbox XML" item carries a muted right-hand hint, "relocate after download" (ref: 34-pool-export-menu.png).
- **Share pressed**:
  - The Share icon turns into a check.
  - A popover under the button reads "Copied. Read-only link to this pool", with the URL input focused and selected (`http://…/#/s/<token>`) and "Open in a new tab →" below it.
  - Toast "Share link copied" / "Read-only view of this pool." (ref: 35-pool-share-popover.png)
- **Drag from bench**: a semi-transparent ghost row follows the pointer over the pool, and the source bench card fades out (ref: 46-drag-bench-into-pool.png).
- **Preview playing**:
  - The row border turns cyan, the play button becomes a cyan pause, and a 2 px cyan progress line runs along the row bottom.
  - Amber text "preview is the original, not this edit" (for an `itunes-original` preview).
  - Fixed bottom player bar: "Michael Jackson — Thriller (House Edit)" / "30S PREVIEW · APPLE (ORIGINAL VERSION) · 120 BPM · 9A (EM)", plus a progress bar and ✕.
  - (ref: 47-preview-player-bar.png)
- **Mobile**:
  - Rows become two-line cards: title/mix/reason/meta first, then a play button, "120 bpm", the Camelot pill and the energy meter. Drag handle and lock sit on the left; the 4 reactions stay on the right.
  - The status bar wraps, and a floating "Bench (12)" pill sits bottom-right (refs: 26-gig-streaming-mobile.png, 50-pool-mobile.png).
  - Toggling the pill renders the bench below the pool; the pill then reads "Hide bench" (ref: 51-bench-mobile.png).

#### 3.5.1 Track row anatomy [V]

The row is a 3-column grid on mobile (4 on desktop). Its parts:
- **Left.** A drag handle (`"Drag to reorder"`, or `"Drag into the pool"` on the bench). A 2-digit index (pool and share, md+). A lock toggle (pool only; `"Lock track"` / `"Unlock track"`). Locked rows get a lime border.
- **Play button**, desktop only (mobile puts it inline under the text). Labels: `"Play 30-second preview"`, `"Pause preview"`, or `"No preview available"` (disabled, speaker-off icon). It shows a spinner while resolving.
- **Text.**
  - "**Artist** — **Title**" in the display font, then the **mix** in cyan.
  - A **"✨ surprise"** badge (violet) with the tooltip **"Deliberately outside your usual taste, still fits the brief."**
  - A second line: `reason` · year · genre (uppercase mono, `sm+`), a **confidence** dot and label (lime = high, amber = medium, red = low). Its tooltip reads "BPM/key confidence: {c}. High = Beatport or two agreeing sources." plus the per-track `note`.
  - Up to **2 source links** (label + external icon).
  - While playing an `itunes-original` preview: amber "preview is the original, not this edit".
- **Right (desktop).**
  - "{bpm} BPM" (or "—").
  - A **Camelot pill**, coloured by hue `((n−1)·30 + 200) mod 360`.
  - A **10-bar energy meter**: bars light up to `energy`, magenta at ≥8, lime at ≥5, cyan below that. `aria-label "Energy {e} of 10"`.
  - Then the 4 reaction buttons (pool, not post-gig); in post-gig mode, the played/landed controls; on the bench, a **"+ Pool"** button.
- The current preview row gets a cyan border and a 2 px progress bar along its bottom.
- A replaced or promoted row gets a lime ring for **2.2 s** (`highlight`).

Tooltips (dark popover, 300 ms delay):
- Reaction buttons show "{Label} · {hint}", e.g. "Fire · Keep + find more like this" (ref: 36-reaction-tooltip.png).
- The surprise badge shows "Deliberately outside your usual taste, still fits the brief." (ref: 37-wildcard-tooltip.png).
- The confidence label shows "BPM/key confidence: low. High = Beatport or two agreeing sources." followed by the muted per-track `note` (ref: 38-confidence-tooltip.png).

#### 3.5.2 Interactions [V]

- **Reactions**: see §6.
- **Lock**: `POST /api/tracks/:id/lock {locked}`. Locked tracks can't be skipped or iced (those buttons are disabled at 30% opacity). Re-dig keeps them.
- **Drag pool→pool** (dnd-kit pointer sensor with a 6 px activation distance, plus keyboard sensor). The reorder is optimistic, sets `ordered: true`, and sends `POST /api/gigs/:id/order {ids}` with every pool id in the new order.
- **Drag bench→pool**: dropped on a row → `POST /api/tracks/:id/promote {index}` (that row's index); dropped on the zone → no index (append). While dragging from the bench, the pool zone gets a dashed lime ring and the drag overlay shows a 720 px ghost row.
- **"+ Pool"** on a bench row: `promote` with no index. If the server demotes a track to keep 50, the toast is **"Pool stays at 50"** / "Benched: {artist} — {title}". A failed drag-promote shows **"Could not add"** / {message} (destructive).
- **Sort** (client-side, then persisted with `POST …/order`):
  - BPM ascending, with null BPM last.
  - Energy ascending.
  - Camelot by `num·2 + (B ? 1 : 0)`, so the order runs 1A, 1B, 2A, 2B, …, with no key last.
  - There's no "current order" menu item. "Current pool order" is only the export menu label. Re-ordering persists, so the pool's current order is simply whatever was saved last.
- **Re-dig**: `POST /api/gigs/:id/regenerate {}`. The gig goes back to generating, the existing pool stays visible, and polling resumes. **[I]** The server keeps 🔒 and 🔥 tracks and replaces the rest. (ref: 48-redig-in-progress.png)
- **Preview prefetch**: when the gig loads, and whenever the pool length, bench length or status changes, the client sequentially calls `GET /api/tracks/:id/preview` for up to 12 tracks whose `previewChecked` is false. It writes `{previewUrl, previewProvider, previewChecked: true}` into the cache. A ref guard means only one sweep runs at a time.

#### 3.5.3 Post-gig mode [V]

The reaction group is replaced by:
- A toggle **"Played"** / **"Not played"** (cyan when on), which sends `POST /api/tracks/:id/played {played: !played, landed: played ? null : undefined}`.
- Three "landed" buttons: **🔥 "Went off"**, **👍 "Worked"**, **👎 "Flopped"**. These send `{landed: key | null}` (keys `fire|up|down`); clicking the active one clears it.

Played rows get a faint cyan background. The banner copy says 🔥 and 👎 feed the taste profile. **[I]** The server turns these into `learned` notes like "Post-gig: … went off".

Captured on a played gig (it auto-enables post-gig mode, and Transitions is on because the gig is ordered):
- The cyan-bordered banner ends "… 5 marked played."
- Five rows have a cyan "PLAYED" chip and one has a grey "NOT PLAYED" chip.
- Active landed buttons (🔥 on two rows, 👍 on one, 👎 on one) are lime-bordered and lime-tinted.
- (ref: 49-post-gig-mode.png)

### 3.6 Share view (`#/s/:token`) [V]

There's no auth gate and no token header: `GET /api/share/:token`.
- Header: "KRATE." + **"Shared pool · read only"**.
- Meta: `{djName} · {theme || "Gig"} · {Mon D, YYYY}`. Then the H1 title, the full brief, and "{n} tracks · in set order" or "{n} tracks · unordered pool".
- Rows use `mode: "share"`: index and play button only, no reactions, locks or drag. **Transition badges show only when `ordered`**.
- Loading: a skeleton. Error: **"This share link is not valid."**

States captured:
- An ordered gig: meta "DJ KYN · SUMMER · AUG 30, 2026", "6 tracks · in set order", transition pills between rows, and only play buttons on the rows (ref: 52-share-view.png).
- An unordered pool on mobile: "50 tracks · unordered pool" (ref: 53-share-view-mobile.png).
- An invalid token: "This share link is not valid." under the header (ref: 54-share-invalid.png).

### 3.7 Taste page (`#/profile`) [V]

If fewer than 10 answers have been given, or Retake was pressed, the page shows the quiz. Otherwise it shows eyebrow "Taste profile", H1 **"What Krate knows about you"**, and a 2-column grid:

1. **"Quiz answers"** card with **"Retake"**. It lists the 10 prompts, each with the chosen option label (or "—").
2. **"Learned from reactions"** card with **"Reset"**. Sub: "🔥 / 🧊 reactions and post-gig ratings move these scores. They are injected into every brief." Two lists:
   - **"Leaning in"** (lime): artists first, then styles (muted). Top 12 positive of each, shown as "+3".
   - **"Steering away"** (cyan): the negative equivalents, shown as "-2".
   - Empty lists show "Nothing yet.".
   - Underneath, the last 6 `notes`, newest first, each prefixed "· ".
   - Reset sends `PUT /api/profile {resetLearned:true}` and toasts **"Learned signals cleared"**.
3. **"Rekordbox export settings"**. Sub: "Rekordbox identifies tracks by file path. The XML uses this folder and filename pattern; after you buy the files, use Rekordbox's Relocate to point missing tracks at the real files." Fields: **"DJ name"**, **"Library folder"** (mono), **"Filename pattern"** (mono) with the hint "Tokens: {artist} {title} {mix} {bpm} {key}". **"Save"** sends `PUT /api/profile {libraryRoot, filePattern, djName}` and toasts **"Saved"**.
4. **"PIN"** (record only; not built in MixInKey). Copy: "Krate is published on a public URL; the PIN keeps everything except read-only share links to you. Changing it signs out every other device." Fields: "Current PIN", "New PIN (4–10 digits)". Buttons: **"Change PIN"** (→ toast "PIN changed" / "Other devices will need the new PIN.", or "Couldn't change PIN" / message) and **"Lock this device"** (`POST /api/auth/logout`, which clears the token).
5. **"Backup & restore"**: see §10.

States captured:
- **Full page**: the Quiz answers card spans the left column. The right column stacks Learned, Rekordbox settings, PIN and Backup. Learned shows "+3"-style scores and 5 notes. "Change PIN" stays disabled until both PIN fields have 4+ digits (ref: 55-taste-profile.png, full page).
- **After Reset**: both lists read "Nothing yet.", the notes list is gone, and the toast reads "Learned signals cleared" (ref: 60-learned-reset.png).
- **After editing Library folder** to `/Volumes/KYN-USB/Krate` and pressing Save: toast "Saved" (ref: 61-export-settings-saved.png).
- **Mobile**: one column. Answer rows put the prompt on the left and the answer right-aligned, wrapping (ref: 62-taste-profile-mobile.png).

### 3.8 404 [V]

A leftover template: a light (`gray-50`) page with "404 Page Not Found" / "Did you forget to add the page to the router?", rendered dark-on-dark inside a dark card, so it's unreadable. (ref: 64-route-404.png)

### 3.9 Toast catalogue [V]

The shadcn toaster has `TOAST_LIMIT = 1`, so only one toast is visible at a time. Radix's default duration is 5 s. Position: top on mobile, bottom-right from `sm`.

| Trigger | Title | Description | Variant |
| --- | --- | --- | --- |
| 🔥 (no replacement) | Fire. Finding more like this for the bench. | — | default |
| 🧊 with replacement | Iced. Replaced and steering away from that lane. | `{artist} — {title} ({mix})` of the replacement | default |
| 👎 Skip with replacement | Skipped. Replaced from the bench. | same | default |
| Skip/Ice, bench empty | Removed. Bench is empty, refilling now. | `{artist} — {title}` of the removed track | default |
| reaction failed | Could not apply reaction | error message | destructive |
| promote demoted a track | Pool stays at 50 | Benched: `{artist} — {title}` | default |
| drag-promote failed | Could not add | error message | destructive |
| share | Share link copied | Read-only view of this pool. | default |
| learned reset | Learned signals cleared | — | default |
| export settings | Saved | — | default |
| backup token rotate | Backup token rotated | Update the scheduled backup job with the new link. | default |
| restore ok | Restore finished | `{gigsAdded} gig(s) added, {gigsSkipped} already present.` | default |
| restore failed | Restore failed | error (≤160 chars) | default |
| PIN change ok / fail | PIN changed / Couldn't change PIN | Other devices will need the new PIN. / message | default |

Toast look: a dark card (bold title, muted description, ✕ on hover), bottom-right on desktop. The destructive variant is a solid red card with white text. Captured:
- 🔥 toast, with the fire counter going to 3 (ref: 39-toast-fire.png).
- 🧊 replaced, with the replacement row ringed lime (ref: 40-toast-ice-replaced.png).
- 👎 replaced (ref: 41-toast-skip-replaced.png).
- 👍 active on a locked row, with 👎/🧊 dimmed (ref: 42-keep-and-lock-state.png).
- The bench-empty toast, with the bench showing "Filling…" and a spinner next to its count (ref: 43-toast-bench-empty-refilling.png).
- The destructive reaction error, showing the raw `500: {…}` text (ref: 44-toast-reaction-error.png).
- "Pool stays at 50" (ref: 45-toast-promote-pool-stays-50.png).

---

## 4. Client → server API surface

All paths are prefixed with `port/5000` in Krate. Authed calls send `x-krate-token`; download links carry `?t=<token>`. On error the client throws `"{status}: {body text}"`. A 401 anywhere clears the token.

### 4.1 Endpoints

| # | Method + path | Request | Response (client-used fields) | Used by | Prov. |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET /api/auth/status` | — | `{ setup: boolean, authed: boolean }` | gate | V |
| 2 | `POST /api/auth/setup` | `{ pin }` | `{ token }` / error `{ message }` | PIN setup | V |
| 3 | `POST /api/auth/login` | `{ pin }` | `{ token }` / error `{ message }` | PIN login | V |
| 4 | `POST /api/auth/change` | `{ current, next }` | `{ token }` | Taste › PIN | V |
| 5 | `POST /api/auth/logout` | — | ignored | Lock this device | V |
| 6 | `GET /api/health` | — | `{ ai: boolean }` | header dot, brief guard (staleTime 60 s) | V |
| 7 | `GET /api/profile` | — | `Profile` (§5) | home, taste | V |
| 8 | `PUT /api/profile` | `{answers}` \| `{resetLearned:true}` \| `{libraryRoot, filePattern, djName}` | `Profile` (replaces cache) | quiz, reset, settings | V |
| 9 | `GET /api/gigs` | — | `GigListItem[]` | home aside, gig list | V |
| 10 | `POST /api/gigs` | `{ title, brief, settings }` | `{ id, … }` (navigates to `/gig/{id}`) | Build the 50 | V |
| 11 | `GET /api/gigs/:id` | — | `GigDetail` | gig page (polled) | V |
| 12 | `PATCH /api/gigs/:id` | `{ title?, ordered?, status? }` (UI only sends `ordered:true`) | `GigDetail` | transitions switch | V |
| 13 | `DELETE /api/gigs/:id` | — | ignored | delete gig | V |
| 14 | `POST /api/gigs/:id/order` | `{ ids: number[] }` | `GigDetail` | drag reorder, sort | V |
| 15 | `POST /api/gigs/:id/regenerate` | `{}` | `GigDetail` | Re-dig | V |
| 16 | `GET /api/gigs/:id/export/xml\|csv\|m3u8\|txt` | `?t=` | file download (new tab) | Export menu | V (path) / I (content) |
| 17 | `POST /api/tracks/:id/react` | `{ reaction: "fire"\|"keep"\|"skip"\|"ice"\|null }` | `GigDetail & { replacement?: Track }` | reactions | V |
| 18 | `POST /api/tracks/:id/lock` | `{ locked: boolean }` | `GigDetail` | lock | V |
| 19 | `POST /api/tracks/:id/promote` | `{ index?: number }` | `GigDetail & { demoted?: Track }` | bench → pool | V |
| 20 | `POST /api/tracks/:id/played` | `{ played?, landed? }` (`landed: "fire"\|"up"\|"down"\|null`) | `GigDetail` | post-gig | V |
| 21 | `GET /api/tracks/:id/preview` | — | `{ url: string\|null, provider: string }` | preview prefetch + play fallback | V |
| 22 | `POST /api/tracks/:id/preview` | `{ url, provider: "deezer" }` | ignored (fire-and-forget) | caches a client-found Deezer URL | V |
| 23 | `GET /api/share/:token` | — (no auth) | `{ djName, title, brief, settings, createdAt, ordered, pool: Track[] }` | share view | V |
| 24 | `GET /api/backup?download=1&t=…` | — | JSON file | Download backup | V (path) / I (shape) |
| 25 | `GET /api/backup?token=<backupToken>` | — (no session) | JSON file (read-only) | scheduled-job link | V (path) / I |
| 26 | `GET /api/backup/token` | — | `{ token }` | Show link | V |
| 27 | `POST /api/backup/token/rotate` | — | `{ token }` | Rotate | V |
| 28 | `POST /api/restore` | the parsed backup JSON | `{ gigsAdded, gigsSkipped }` | Restore from file | V |

Every mutation in rows 12, 14, 15 and 17–20 replaces the `["/api/gigs", id]` cache with the response. So **each mutation must return the full `GigDetail`**, and on error the client invalidates and refetches.

**Error codes the client handles explicitly** [V]: 401 (clear the token → PIN screen), 404 on `GET /api/gigs/:id` ("Gig not found", no retry), `!ok` on share ("This share link is not valid."). Everything else is surfaced as raw `"{status}: {body}"` text (brief composer) or the toast description.
**[I]** Cost caps (per-visitor/global) aren't modelled in the client at all; a 429 would just print its raw body under the Build button (ref: 16-brief-create-error.png, fixture text). MixInKey needs a real "research is paused" state (BRIEF ground rule 5).

**Observed traffic.** Across the full capture run, the client actually issued these calls to the intercepted API; method + path patterns match the table:
- `GET /api/tracks/:id/preview` ×349 (prefetch sweeps)
- `GET /api/auth/status` ×67, `GET /api/gigs/:id` ×65, `GET /api/health` ×63, `GET /api/gigs` ×20, `GET /api/profile` ×17
- `POST …/react` ×13, `PUT /api/profile` ×6, `POST /api/gigs` ×4, `POST …/promote` ×3
- ×2 each: `POST …/order`, `POST …/regenerate`, `PATCH /api/gigs/:id`, `GET /api/share/:token`, `GET /api/backup/token`, `POST /api/backup/token/rotate`, `POST /api/restore`
- `POST /api/auth/login` ×1

Observed bodies include `{"ordered":true}`, `{"reaction":"skip"}`, `{"ids":[…50 ids…]}`, `{"resetLearned":true}`, `{"libraryRoot":…,"filePattern":…,"djName":…}` and `{"answers":{"q1":"b",…,"q10":"a"}}`. Some endpoints are verified from the code only, because the run didn't exercise them: lock, played, preview `POST`, the export and backup downloads, delete, and auth setup/change/logout.

### 4.2 Polling and "streaming" mechanics [V]

- **There is no SSE or WebSocket. Progress is plain polling through React Query `refetchInterval`.**
  - `GET /api/gigs/:id` refetches **every 2500 ms while `generating || refilling || status === "generating"`**, and stops otherwise.
  - `GET /api/gigs` refetches **every 3000 ms while any item has `generating`**.
- "Tracks stream in" because each poll returns the growing `pool`, plus the current `stage` string and the full `log` array. The client re-renders the list and adds skeleton rows for the remainder (up to 4).
- Gig detail retries: `retry: (n, err) => ![401,404].includes(err.status) && n < 5`, `retryDelay: min(1000·2^n, 8000)`. The previous data stays on screen during errors. The "couldn't reach the server… research keeps running on the server" screen appears only when there is **no** cached data.
- **[I]** The research runs server-side and is durable. The client only ever polls, and the copy promises "research keeps running on the server". `refilling` is a separate server flag for bench refills after reactions.

### 4.3 Preview resolution order [V]
1. If `track.previewUrl` exists, use it (provider = `previewProvider || "cached"`).
2. Otherwise, a **client-side Deezer JSONP search**: `https://api.deezer.com/search?q={artist title mix}&limit=8&output=jsonp&callback=__dz_{id}_{ts}`, with a 3.5 s timeout.
   - Scoring normalises strings to `[a-z0-9 ]`. A candidate must contain the first word of the title, and its artist (or title) must contain the first word of the artist.
   - +2 if it matches the first word of the mix (or, when there's no mix, the candidate has no "remix/edit" beyond the title); +1 if the candidate title starts with the title.
   - If a mix was requested and the best score is below 2, it's rejected.
   - On success it fire-and-forgets `POST /api/tracks/:id/preview {url, provider:"deezer"}`.
3. Otherwise `GET /api/tracks/:id/preview` → `{url, provider}`. Provider values the client knows: `deezer`, `itunes`, `itunes-original`, `none`, `cached`.
4. If there's still no URL, the track joins a `missing` set and the button becomes "No preview available".

There is one shared `Audio` element (volume 0.9, `preload="none"`). Clicking the current track toggles pause.

---

## 5. Data model

### 5.1 Server tables: Drizzle SQLite schema leaked in the bundle [V]
```ts
// table "profile"
interface ProfileRow {
  id: string;                         // text PK
  answers: string;                    // JSON, default "{}"
  learned: string;                    // JSON, default "{}"
  libraryRoot: string;                // default "/Users/keyan/Music/Krate"
  filePattern: string;                // default "{artist} - {title} ({mix}).mp3"
  djName: string;                     // default "DJ KYN"
  pinHash: string;                    // default ""   (not built in MixInKey)
  backupToken: string;                // default ""
}
// table "gigs"
interface GigRow {
  id: number;                         // integer PK autoincrement
  title: string; brief: string;
  settings: string;                   // JSON, default "{}"
  status: string;                     // default "draft"; client checks "generating" | "played" | "error"
  stage: string;                      // default "" — human-readable progress line
  log: string;                        // JSON string[], default "[]"
  ordered: boolean;                   // default false — pool is in set order
  refilling: boolean;                 // default false — bench refill in progress
  shareToken: string;                 // not null
  researchNotes: string;              // default ""
  createdAt: string;                  // ISO text
}
// table "tracks"  (pool and bench share one table)
interface TrackRow {
  id: number; gigId: number;
  position: number;                   // default 0
  bucket: string;                     // default "pool"; "bench" for bench rows
  artist: string; title: string;
  mix: string;                        // default "" — e.g. "A-Trak Remix"
  bpm: number | null; camelot: string | null;   // "8A"
  energy: number;                     // 1–10, default 5
  year: number | null;
  genre: string;                      // default ""
  reason: string;                     // default "" — one-line why-it-fits
  confidence: string;                 // default "medium"; "high" | "medium" | "low"
  sources: string;                    // JSON [{label, url}], default "[]"
  beatportUrl: string | null;
  previewUrl: string | null; previewProvider: string | null;
  previewChecked: boolean;            // default false
  surprise: boolean;                  // default false — wildcard
  locked: boolean;                    // default false
  reaction: string | null;            // "fire" | "keep" | "skip" | "ice"
  played: boolean;                    // default false
  landed: string | null;              // "fire" | "up" | "down"
  note: string;                       // default "" — confidence tooltip text
  createdAt: string;
}
```

### 5.2 API shapes as the client consumes them [V unless marked]
```ts
type Reaction = "fire" | "keep" | "skip" | "ice";
type Landed = "fire" | "up" | "down";
interface Source { label: string; url: string }
interface Track extends Omit<TrackRow, "sources"> { sources: Source[] }
interface GigSettings { theme?: string; ageMin?: number; ageMax?: number; crowdType?: string;
  decadeMin?: number; decadeMax?: number; genres?: string[]; energyMin?: number; energyMax?: number }
interface GigListItem { id: number; title: string; brief: string; settings: GigSettings;
  status: string; createdAt: string; generating: boolean; poolCount: number; playedCount: number }
interface GigDetail extends Omit<GigRow, "settings" | "log"> {
  settings: GigSettings; log: string[]; generating: boolean; pool: Track[]; bench: Track[] }
interface Profile { id: string; answers: Partial<Record<"q1"|"q2"|"q3"|"q4"|"q5"|"q6"|"q7"|"q8"|"q9"|"q10", "a"|"b">>;
  learned: { artists: Record<string, number>; styles: Record<string, number>; notes: string[] };
  libraryRoot: string; filePattern: string; djName: string }   // [I] pinHash/backupToken presumably stripped
interface SharedPool { djName: string; title: string; brief: string; settings: GigSettings;
  createdAt: string; ordered: boolean; pool: Track[] }
interface RestoreResult { gigsAdded: number; gigsSkipped: number }
interface PreviewResult { url: string | null; provider: "deezer"|"itunes"|"itunes-original"|"none"|string }
```
**[I]** The research run has no separate entity in Krate. Its state is `gigs.status/stage/log/refilling/researchNotes`. The backup JSON is "Everything (profile, gigs, tracks, reactions) as one JSON file". Its exact shape isn't visible, and restore matches existing gigs by an unknown key.

---

## 6. Reaction semantics (exact) [V]

| Key | Emoji | `aria-label` / tooltip title | Tooltip hint | Effect on pool | Curation | Toast |
| --- | --- | --- | --- | --- | --- | --- |
| `fire` | 🔥 | **Fire** | **"Keep + find more like this"** | stays (counter "🔥") | positive signal; ranks the bench; kept on Re-dig | "Fire. Finding more like this for the bench." |
| `keep` | 👍 | **Keep** | **"Keep, no effect on curation"** | stays | none | none |
| `skip` | 👎 | **Skip** | **"Remove, no effect on curation"** | removed, replaced from the bench | none | "Skipped. Replaced from the bench." + replacement, or "Removed. Bench is empty, refilling now." |
| `ice` | 🧊 | **Ice** | **"Remove + find less like this"** | removed, replaced from the bench | negative signal | "Iced. Replaced and steering away from that lane." + replacement, or the bench-empty toast |

Details:
- Tooltips render as "{label} · {hint}". Button order: 🔥 👍 👎 🧊.
- Clicking an active 🔥 or 👍 again sends `reaction: null` (un-react). 👎/🧊 have no un-react because the row disappears.
- **Locked tracks can't be skipped or iced.**
- The active 🔥 is magenta-filled; the active 👍 is lime-filled.
- The replacement row is highlighted for 2.2 s.
- **[I]** On the server: skip/ice remove the track (`bucket` changes or the row is deleted) and promote the top bench track into the same slot. If the bench is empty, the server sets `refilling` and researches more. 🔥/🧊 adjust `profile.learned.artists/styles` and append a note (the Taste page sub-copy says "They are injected into every brief"). Bench ranking uses the 🔥/🧊 signals ("ranked by your 🔥 and 🧊").
- Post-gig "landed" reactions (§3.5.3) are separate: 🔥 "Went off", 👍 "Worked", 👎 "Flopped".

Note on the brief's wording: BRIEF.md lists "🔥 Keep + find more like this / 🧊 Remove + find less like this / Skip / Keep". The bundle also gives Skip and Keep emojis (👎 and 👍) and short labels (Fire, Keep, Skip, Ice).

## 7. Wildcards, sorts, transition grading [V]

**Wildcard.** `track.surprise === true` renders the badge **"✨ surprise"** with the tooltip **"Deliberately outside your usual taste, still fits the brief."** The status bar counts them as "{n} ✨". The UI never says "wildcard"; that's BRIEF.md's word. **[I]** The server decides which picks are surprises (about 10% in my fixture; the real ratio is unknown).

**Sorts** (menu "Order the pool"): "By BPM, low to high" · "By energy, warm-up to peak" · "Around the Camelot wheel". Plus manual drag. All of them persist the order and set `ordered = true`. That's what share uses to say "in set order", and it's the default state of the Transitions switch.

**Transition badge** (between consecutive rows when Transitions is on, and in ordered share views). Text: `"{A.camelot} → {B.camelot} · {±n} BPM · {key label}"`.
- Key grade (circular distance `d` on the 1–12 ring):
  - same letter, d=0 → green "same key"
  - same letter, d=1 → green "adjacent key"
  - other letter, d=0 → green "relative key"
  - same letter, d=2 → yellow "+2 energy jump"
  - other letter, d=1 → yellow "diagonal"
  - same letter, d=7 → yellow "fifth" (**unreachable**: d is at most 6)
  - else → red "key clash"
  - a missing key → "key ?"
- BPM grade: the delta is the smallest gap against B, 2B or B/2, as a % of A. ≤3% green, ≤6% yellow, else red. The label shows the raw rounded difference, e.g. "+2 BPM".
- Overall: red if either is red; unknown if both are unknown; yellow if either is yellow or unknown; else green.
- **The `grade-green/yellow/red` CSS classes don't exist in the shipped CSS, so every badge renders uncolored** (ref: 31-pool-transitions-on.png, 52-share-view.png).

**Camelot → key name** (used in the player bar; **[I]** probably also Rekordbox `Tonality`):
- 1A–12A: Abm, Ebm, Bbm, Fm, Cm, Gm, Dm, Am, Em, Bm, F#m, Dbm
- 1B–12B: B, F#, Db, Ab, Eb, Bb, F, C, G, D, A, E

## 8. Taste quiz: the 10 questions (exact, in bundle order) [V]

| id | Prompt | "This" (a): label — tags | "Or that" (b): label — tags |
| --- | --- | --- | --- |
| q1 | Peak-time weapon of choice? | **Big-room EDM drops** — big room, festival EDM, 2010s EDM | **Groovy tech house** — tech house, groove, underground |
| q2 | Throwback era you reach for first? | **2010s festival EDM** — 2010s, EDM throwbacks, electro house | **90s / 2000s house & garage** — 90s house, 2000s, UK garage, classic house |
| q3 | Vocals in your sets? | **Vocal anthems** — vocal anthems, singalong hooks | **Instrumental tools** — instrumental, DJ tools, dub mixes |
| q4 | Hip-hop / R&B edits? | **Love them** — hip-hop edits, R&B edits, open format | **Rarely** — electronic only |
| q5 | Disco, funk and nu-disco? | **Yes, always** — disco, nu-disco, funk, disco house | **Not my lane** — no disco |
| q6 | Home tempo? | **120 - 126 house** — house tempo, 120-126 BPM | **126 - 132+ big room / tech** — high tempo, 126-132 BPM |
| q7 | Bass music moments (dubstep, trap, DnB)? | **Bring the drops** — dubstep, trap, drum and bass, bass music | **Keep it four-on-the-floor** — four-on-the-floor only |
| q8 | Latin, reggaeton and afro house? | **Yes** — latin house, reggaeton, afro house | **Rarely** — no latin |
| q9 | Pop remixes and Top 40 bootlegs? | **Crowd-pleasers, yes** — pop remixes, bootlegs, crowd-pleasers | **Keep it underground** — underground, no pop |
| q10 | How do you build a night? | **Slow burn, long arc** — long arc, warm-up to peak | **Bangers from minute one** — high energy start, peak-time only |

The cards show only the first 3 tags. **[I]** The tags of the chosen answers are what get injected into research prompts.

**Discrepancy with BRIEF.md.** The brief lists "Crowd-pleasers vs underground" as its own question and doesn't mention "Home tempo?". In the bundle, crowd-pleasers vs underground is q9's answer pair ("Pop remixes and Top 40 bootlegs?"), and "Home tempo?" is q6. The brief says its list "comes from the bundle", so the bundle set above is authoritative. Also note the answers lean EDM/open-format, while the requester plays house, UKG and Afro house. Phase 2 may want to keep the 10 prompts and re-tag the options (logged as a judgment call, not decided here).

## 9. Exports and Rekordbox XML settings

Export menu [V] (label **"Current pool order"**; each item opens in a new tab):
| Item | Path | Note |
| --- | --- | --- |
| **"Rekordbox XML"** + hint "relocate after download" | `/api/gigs/:id/export/xml` | built **server-side** |
| **"CSV (all fields)"** | `/api/gigs/:id/export/csv` | server-side |
| **"M3U8 playlist"** | `/api/gigs/:id/export/m3u8` | server-side |
| **"Buy list (Beatport links)"** | `/api/gigs/:id/export/txt` | plain text, server-side |
| separator, then **"Set library path for XML →"** | → `#/profile` | |

Rekordbox settings [V] (Taste page; stored on `profile`):
- **DJ name**, default **`DJ KYN`**
- **Library folder**, default **`/Users/keyan/Music/Krate`**
- **Filename pattern**, default **`{artist} - {title} ({mix}).mp3`**. Tokens: `{artist} {title} {mix} {bpm} {key}`.

**The XML is not built client-side, so its exact structure isn't in the bundle.** [I] Based on the settings copy ("Rekordbox identifies tracks by file path … use Rekordbox's Relocate") and Rekordbox's documented `DJ_PLAYLISTS` format, the server most likely emits something like:
```xml
<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0">
  <PRODUCT Name="Krate" Version="…" Company="…"/>
  <COLLECTION Entries="50">
    <TRACK TrackID="1" Name="Heads Will Roll (A-Trak Remix)" Artist="Yeah Yeah Yeahs"
           Genre="Electro House" Year="2009" AverageBpm="128.00" Tonality="Em"
           Comments="…reason…" Location="file://localhost/Users/keyan/Music/Krate/Yeah%20Yeah%20Yeahs%20-%20Heads%20Will%20Roll%20(A-Trak%20Remix).mp3"/>
    …
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="1">
      <NODE Name="{gig title}" Type="1" KeyType="0" Entries="50">
        <TRACK Key="1"/> …
      </NODE>
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>
```
Phase 4 must validate this against Rekordbox's schema, not against this guess. Open questions to settle in Phase 4: how an empty `{mix}` renders (the default pattern would leave "()"), filename sanitising, and USB paths for an XDJ-XZ.

## 10. Share and backup/restore token behaviour [V unless marked]

**Share.**
- Each gig has a `shareToken` (not null, created with the gig **[I]**). The share URL is built client-side: `${origin}${pathname}#/s/${shareToken}`.
- Clicking **Share** copies the URL (the icon becomes a check for 1.5 s), opens a popover ("Copied. Read-only link to this pool" + a read-only, select-on-focus input + "Open in a new tab →"), and toasts "Share link copied / Read-only view of this pool."
- The share endpoint needs no auth and returns only the pool (no bench, no log).
- There's no UI to revoke or rotate a share token.

**Backup and restore.** Section copy: "Everything (profile, gigs, tracks, reactions) as one JSON file. A scheduled job pulls the same file daily using the backup link below. Restoring merges: gigs you already have are skipped."
- **"Download backup"** → `GET /api/backup?download=1&t=<session token>` (new tab).
- **"Restore from file"**: a hidden `<input type=file accept="application/json">`. The label changes to "Restoring…" while busy. The client `JSON.parse`s the file and `POST /api/restore`s the parsed object, then invalidates every query.
- Label **"Backup link for scheduled jobs"**. **"Show link"** → `GET /api/backup/token` → `{token}`. The link is shown as an absolute URL: `{origin}/port/5000/api/backup?token={backupToken}` (read-only, select-on-focus).
- **"Rotate"** → `POST /api/backup/token/rotate` → the new `{token}` + toast.
- Footnote: "Anyone with this link can download your data (not change it). Rotate it if it leaks."
- **[I]** The backup token is a separate long-lived read-only credential that bypasses the PIN, for cron-style pulls.

States captured:
- The link revealed in a mono read-only input, with a "Rotate" outline button beside it (ref: 56-backup-link-shown.png).
- After Rotate, the toast "Backup token rotated" / "Update the scheduled backup job with the new link." (ref: 57-backup-token-rotated.png).
- A successful restore: "Restore finished" / "2 gig(s) added, 3 already present." (counts are fixture) (ref: 58-restore-finished.png).
- A restore of a non-JSON file: "Restore failed" / the browser's `JSON.parse` message, e.g. "Unexpected token 'o', "not json" is not valid JSON" (ref: 59-restore-failed.png).

## 11. Research engine: what the client reveals [I unless marked]
- **[V copy]** "Three parallel web searches, then every candidate is checked against Beatport and friends for BPM and key." "Fresh web research every time: Beatport edits, mainstream originals, BPM and Camelot with sources." "Live web research with Perplexity. Takes about 1–3 minutes". Confidence: "High = Beatport or two agreeing sources."
- **[V fields]** Each track carries `reason`, `genre`, `year`, `energy` (1–10), `confidence`, `sources[]`, `beatportUrl` and `note`. The gig carries `stage`, `log[]` and `researchNotes`.
- **[I]** Flow: build prompts from brief + settings + quiz tags + learned signals → 3 parallel Perplexity searches (different angles) → extract structured candidates → dedupe → verify BPM/key per candidate → write to `tracks` as each one verifies (pool until 50, then overflow to the bench) → flag surprises → write `researchNotes` → `status` done. Re-dig keeps locked and 🔥 tracks. Bench refill after reactions runs as a smaller research pass with `refilling = true`.
- **[I]** The fixture log lines in the reference shots (24-gig-digging.png, 25-gig-streaming-log.png, 27-gig-nothing-verified.png) are my invention; Krate's real log wording is unknown.

## 12. What I could not reach or verify
- Anything server-side: real log/stage wording, research prompts, how candidates are verified, bench ranking, how the learned scores are computed, export file contents (XML/CSV/M3U8/TXT), the backup JSON shape, restore matching, cap/limit behaviour and messages.
- The `status` values other than `generating | played | error` (the schema default is `draft`; the client treats anything else as ready).
- Native `confirm()` for gig delete: copy verified, dialog not screenshotted (it's browser chrome).
- The PIN "change PIN" toasts: copy verified, not captured, since MixInKey won't build the PIN.
- The real Krate (krate.pplx.app) wasn't contacted; everything comes from the local bundle.

## 13. Krate quirks and bugs worth not copying [V]
1. The transition badge colour classes (`grade-*`) are missing from the CSS, so the badges are uncolored.
2. The "fifth" key rule is unreachable (distance capped at 6). Real fifth relations are already "adjacent" on the Camelot wheel.
3. Server errors are shown as raw `"429: {\"message\":…}"` text, both under the Build button and in reaction toasts.
4. The 404 page is a light-theme scaffold, unreadable on the dark app.
5. "DJ KYN" is hard-coded in the header, while `djName` is configurable.
6. The auth token isn't persisted (in-memory only).
7. Only one toast at a time (limit 1). Rapid reactions overwrite each other.
8. There are no artwork, energy/danceability sources or Camelot data beyond the label. Track identity is just artist/title/mix text, with no provider IDs.
9. The quiz tags are EDM/open-format heavy.

---

## 14. Mapping: every Krate feature → MixInKey

Phases are from BRIEF.md. Names are proposals for the phase agents (Phase 1 creates the tables). MixInKey facts used here: Next.js App Router, `visitorFetch` + `x-client-id` (`lib/visitor-id.ts`), the BPM/key pipeline in `lib/audio-analysis.ts` (ReccoBeats → GetSongBPM → SoundNet → MusicBrainz, keyed by `spotify_id`), `tracks_cache`, Deezer previews (`lib/deezer.ts`, `/api/deezer/preview`), Essentia (`lib/essentia-client.ts`), Camelot helpers (`lib/camelot.ts`), `@hello-pangea/dnd` (Set Planner), no toast library and no data-fetching library yet.

**Owner rule: recommendations are owned by a separate agent.** That agent owns the recommendation engine: `lib/recs/`, which also powers What's Next and Bridge tracks. Dig must **not** build a second engine. Concretely:
- Krate's **bench ranking**, **bench refill** and any **"find more like this" candidate generation** (after 🔥, and after skip/ice when the bench needs topping up) call that engine's `getRecommendations()` interface.
- Dig keeps only what is specific to it: the Perplexity research run that builds the first pool from a brief, persistence of the pool, bench and reactions, the "pool stays at 50" rule, and the UI/toasts.
- I haven't seen the signature of `getRecommendations()`. The inputs listed below are what Dig would need to pass, and a request to the recs agent, not a contract:
  - seeds (🔥 / 🔒 tracks)
  - negative seeds (🧊 tracks)
  - the taste profile (quiz tags + learned signals)
  - the gig's brief settings and popularity slider
  - an exclude list (pool + bench + iced + "never play again")
  - a count

| Krate screen / feature / route | Krate API | MixInKey phase | Proposed MixInKey home (route · component · table · API) | Upgrade / difference |
| --- | --- | --- | --- | --- |
| PIN gate, PIN card, change PIN, lock device | `/api/auth/*` | — (**not built**) | none. Every Dig route scopes by `client_id` via `visitorFetch` (`x-client-id`). Optional Supabase Auth comes in Phase 7. | Per the brief, **don't build the PIN**. Use RLS by `client_id` + share tokens. |
| App shell: New gig / Gigs / Taste + "Live research on" dot | `/api/health` | 1 (IA) + 2 | Sidebar/mobile nav "Dig" (Phase 1 cycle IA). Research status chip from `GET /api/dig/status` → `{ ai, paused, reason, remainingToday }` | Adds cap state ("research is paused"); drops the hard-coded "DJ KYN". |
| Taste quiz (10 Q, retake) | `GET/PUT /api/profile {answers}` | 2 | `/taste` (quiz mode) · `components/dig/taste-quiz.tsx` · table `taste_profiles (client_id, answers jsonb, learned jsonb, updated_at)` · `GET/PUT /api/taste` | The same 10 prompts (§8). The card UI (This / Or that) fits "buttons, not a chat box". Answers shape research and ranking. |
| "What Krate knows about you" | `GET /api/profile`, `PUT {resetLearned}` | 2 (+6 feeds it) | `/taste` · `components/dig/taste-profile-view.tsx` · title **"What MixInKey knows about you"** · `POST /api/taste/reset` | Phase 6 adds pattern-recognition insights and the "never play again / always play" lists as extra learned signals. |
| Learned signals (artists/styles ±, notes) | server | 2 | `taste_profiles.learned jsonb {artists, styles, notes}` (or a `taste_signals` table). Updated from `track_reactions` + post-gig/perform data | The source of truth is the `track_reactions` rows; learned is derived and resettable. These signals feed the Perplexity research prompts (Dig) and are passed as taste input to `getRecommendations()` (recs agent). Dig does not score candidates itself. |
| Brief composer (`#/`) | `POST /api/gigs` | 2 | `/dig` (new brief) · `components/dig/brief-composer.tsx` · `POST /api/gigs` (Zod) → creates `gigs` + `research_runs` | Adds **"tracks I already want"** (reuse `components/track-search.tsx`), the **popularity slider**, and examples (Halloween, Fourth of July, rooftop/day party). Keeps all Krate settings. Keeps the auto-title rule (`lib/dig/gig-title.ts`). |
| Seed-one-track + vibe questions (not in Krate) | — | 2 | `/dig/seed` · `components/dig/vibe-questions.tsx` | New in MixInKey: 4–6 emoji button questions → generated brief → the same research. |
| Optional settings object | `gigs.settings` | 2 | `gigs.brief_settings jsonb` (same keys as `GigSettings` + `popularity`) | — |
| Live research engine | server | 2 | `lib/dig/research.ts` (3 parallel Perplexity searches, structured extraction, dedupe) · `research_runs (id, client_id, gig_id, status, stage, log jsonb, counts jsonb, notes, error, started_at, finished_at)` · durable job + worker route (or Vercel Workflow) | **Every candidate goes through MixInKey's pipeline** (Spotify search → `spotify_id` → `lib/audio-analysis.ts` providers → `tracks_cache` → Essentia fallback). Store Krate-style web sources **and** provider data. Confidence = agreement score. Caps (per-visitor + global), result caching per normalised brief, mock mode (a 50-track run streaming over ~20 s). |
| Progress polling (2.5 s gig, 3 s list) | `GET /api/gigs/:id` | 2 | `GET /api/gigs/[id]` (gig + run + pool + bench) polled every ~2.5 s while running, or SSE `GET /api/gigs/[id]/events` with polling fallback | Keep the "Your gig is safe; research keeps running on the server" copy. Reopening the gig resumes. |
| Research log + stage + research notes | `gigs.stage/log/researchNotes` | 2 | `research_runs.stage/log/notes` · `components/dig/research-log.tsx` | Log lines get per-provider detail (which providers agreed). |
| Error states: no key / cap / nothing verified / server unreachable | raw text | 2 | `{ error, code }` JSON with codes `no_key`, `cap_visitor`, `cap_global`, `nothing_verified`, `provider_timeout` | Proper "research is paused" UI, not raw JSON. Keep "Nothing verified. Check the research log, then re-dig." |
| Pool of 50 (track rows) | `GigDetail.pool` | 2 | `/gigs/[id]` (Dig tab) · `components/dig/pool-track-row.tsx` · table `gig_pool_tracks (client_id, gig_id, position, track ref/spotify_id, artist, title, mix, bpm, camelot, energy, danceability, year, genres, reason, confidence, sources jsonb, provider_data jsonb, preview_url, artwork_url, is_wildcard, locked, created_at)` | Adds **artwork**, cross-checked BPM/key, **energy + danceability** from providers, and MixInKey's Camelot styling (`getKeyCompatStyle`). Mobile: one-thumb reaction bar. |
| Bench ("Might also work") + refill | `GigDetail.bench`, `refilling` | 2 (UI, storage) + **recs agent** (ranking, candidates) | `gig_bench_tracks` (same columns + the `rank_score`/reason returned by recs) · `components/dig/bench-panel.tsx` · the refill job calls **`getRecommendations()` from `lib/recs/`**, never a Dig-local engine | Initial bench = overflow from the Perplexity research run. **Re-ranking and refills come from `getRecommendations()`**, seeded by the gig's 🔥/🔒 tracks and steered away from 🧊, with the taste profile, brief settings and popularity slider passed in. Dig persists the results and sets `refilling` while a refill is in flight. Auto-refill when below a threshold. The pool is always 50. Candidates still go through the BPM/key pipeline (via recs or Dig, whichever owns enrichment; agree with the recs agent). |
| Reactions 🔥 👍 👎 🧊 | `POST /api/tracks/:id/react` | 2 (+ recs agent for "find more like this") | `POST /api/gigs/[id]/tracks/[trackId]/react` · table `track_reactions (client_id, gig_id, track ref, artist, title, reaction, created_at)` | Exact labels, hints and toasts from §6. Skip/Ice swap in the top bench track (Dig logic). 🔥 "find more like this" and 🧊 "find less like this" are implemented as a `getRecommendations()` call (🔥 track as seed, 🧊 as negative seed) whose results top up the bench, plus updates to learned signals for future research prompts. 👍/👎 have no curation effect. Phase 3 reuses 🔥/❄️ feedback buttons. |
| Lock 🔒 | `POST /api/tracks/:id/lock` | 2 | `gig_pool_tracks.locked` · `POST …/lock` | Locked ⇒ can't skip/ice. Kept on re-dig. |
| Bench → pool (+ Pool, drag) and "Pool stays at 50" | `POST /api/tracks/:id/promote` | 2 | `POST /api/gigs/[id]/bench/[trackId]/promote {index?}` · DnD with `@hello-pangea/dnd` (already a dependency) | Same demotion rule and toast. |
| Drag reorder + 3 sorts | `POST /api/gigs/:id/order` | 2 (sorts) → 3 (arc ordering) | `POST /api/gigs/[id]/order {ids}`; `gigs.pool_ordered` | Brief adds "current order" as a 4th option. Phase 3 adds the arc-shaped auto-order ("Build a set from this pool"). |
| Transition badges (green/yellow/red) | client `L9` | 2 (display) / 3 (logic) | Replace with Phase 3 **multi-factor mix badges** (Smooth Mix, Subtle Shift, …). The rule table belongs in a pure `lib/` module (e.g. `lib/mix-badges.ts`; today's BPM-only badge logic lives in `components/mix-badges.tsx`). | Krate's badges are uncolored (bug). Use MixInKey's compatibility engine. |
| 30 s previews + player bar | `GET/POST /api/tracks/:id/preview`, Deezer JSONP | 2 | Server-side `lib/deezer.ts` / `/api/deezer/preview`, resolved during research and stored on the row · shared `components/preview-player-bar.tsx` | No client JSONP. Previews come from the pipeline (and feed Essentia when providers miss). |
| Wildcard "✨ surprise" | `track.surprise` | 2 | `gig_pool_tracks.is_wildcard` · badge **"✨ wildcard"** with tooltip "Deliberately outside your usual taste, still fits the brief." | The brief calls them wildcards. The copy is kept verbatim. |
| Confidence + sources | `confidence`, `sources`, `note` | 2 | `confidence` enum + `confidence_score` · `sources jsonb` (web + provider) · tooltip | Upgrade: "High = Beatport or two agreeing sources" becomes "web sources and MixInKey providers agree". |
| Re-dig (keeps 🔒 + 🔥) | `POST /api/gigs/:id/regenerate` | 2 | `POST /api/gigs/[id]/research` (new `research_runs` row) | A fresh Perplexity research run (Dig-owned) that keeps 🔒/🔥 tracks. The bench is then re-ranked via `getRecommendations()`. Counts against caps. Mock-mode friendly. |
| Gig list + recent gigs + delete | `GET /api/gigs`, `DELETE` | 2 | `/gigs` · `components/gigs/gig-card.tsx` · table `gigs (id, client_id, name, brief, brief_settings, date, venue_notes, status, share_token?, created_at)` | Status uses the cycle (digging → planned → prepped → played → reviewed) with the Phase 1 cycle indicator, plus date and pool size. Replace native `confirm` with an in-app dialog. |
| Post-gig mode (played / went off / worked / flopped) | `POST /api/tracks/:id/played` | 6 (Review) | Derived from `perform_sessions/perform_events` (Phase 5). Manual fallback "Mark what you played" on `/gigs/[id]/review`. Landed ratings → `track_reactions` (kind `landed`) | Feeds the taste profile and the graveyard ("never play again / always play"). |
| Exports: Rekordbox XML, CSV, M3U8, buy list | `GET /api/gigs/:id/export/*` | 4 (Prep) | `lib/export/rekordbox-xml.ts`, `m3u8.ts`, `csv.ts`, `buy-list.ts` (pure, unit-tested, parse-back tests) · export dialog on `/gigs/[id]/prep` | Validate against Rekordbox's XML schema. The buy list becomes HTML/CSV with Beatport search links, listing only tracks not owned (Phase 4 local library match). USB/XDJ-XZ notes. |
| Rekordbox export settings (DJ name, library folder, filename pattern) | `PUT /api/profile` | 4 | Stored per visitor (e.g. `taste_profiles.export_settings jsonb` or a small `visitor_settings` table); editable in the export dialog | Keep the tokens `{artist} {title} {mix} {bpm} {key}`. Pattern default `{artist} - {title} ({mix}).mp3`, but handle an empty mix. Neutral library default (don't ship `/Users/keyan/...`). |
| Share read-only pool | `GET /api/share/:token`, `#/s/:token` | 2 (pool) / 6 (tracklist page) | `/share/[token]` · table `share_tokens (token, client_id, gig_id, scope 'pool'\|'tracklist'\|'backup', created_at, revoked_at)` · read via a `security definer` SQL function | Add revoke/rotate. Phase 6 adds the 1001Tracklists-style tracklist page. |
| Backup & restore + rotatable backup token | `/api/backup*`, `/api/restore` | 6 | `GET /api/backup` (scoped by `client_id`), `GET /api/backup?token=` (read-only), `POST /api/backup/token/rotate`, `POST /api/restore` (merge, skip existing). Token in `share_tokens` (scope `backup`) or a `backup_tokens` table | Covers **all** visitor data (setlists, favourites, history, gigs, reactions, taste). Keep the copy "Anyone with this link can download your data (not change it). Rotate it if it leaks." |
| Toasts | shadcn toaster (limit 1) | 1/2 | A small toast primitive in `components/ui/` (no new dependency unless justified) | Allow stacking (≥3), and keep Krate's voice in the copy. |
| 404 page | scaffold | — | Next.js `app/not-found.tsx` in MixInKey style | Krate's is broken. |

---

## 15. Screenshot index
See `captions.md` (one line per screenshot, 64 files, kept in `/home/murmur/workspace/cycle-build/krate/screenshots/`, not in the repo). All captures are 1440×900 desktop or 390×844 mobile (three desktop shots are full-page: 13-brief-filled.png, 17-brief-no-key-no-gigs.png, 55-taste-profile.png), taken from the static build with fixture APIs. Track lists, BPM/keys, log lines and server error messages are **fixture data [F]**.

How I captured them (reproducible; the scratch dir `/home/murmur/krate-work/` is outside the repo):
- `serve.mjs`: a static server for `/home/murmur/krate-ref` with SPA fallback. `/port/5000/*` returns 502 to emulate "no server".
- `fixtures.mjs` + `mock.mjs`: Playwright `page.route` handlers for every endpoint in §4, with stateful gigs, streaming, reactions and bench, and forced failures (401/404/429/500/502).
- `capture.mjs`: the scenario walker. `run.sh` starts the server, runs it and stops it.
- `pretty.js`: the Prettier output of the bundle. `strings.tsv`: the extracted copy strings.

Browser console during the full run: only the expected `Failed to load resource` errors, from the scenarios that deliberately return 401/404/429/500/502. There were no JS exceptions (`pageerror`) and no React warnings.
