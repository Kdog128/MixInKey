# API contract for the Dig UI

Everything the Dig UI (Phase 2b) needs from the backend built in Phase 2a: routes, request and response shapes, polling, toasts and error codes, plus the pure modules to import client-side. The backend's design is in [`lib/dig/README.md`](../lib/dig/README.md). Types live in `lib/dig/model.ts` (shared with the server), so import them rather than redeclaring.

All calls carry the visitor header: use `visitorFetch` from `lib/visitor-id.ts` — or the typed wrappers in `lib/dig/client.ts`, which the Dig UI uses. Every request body is validated with Zod; a bad body answers `400 { error }` naming the first problem.

## Errors

Every Dig error is JSON:

```ts
{ error: string; code: DigErrorCode; paused: boolean; toast?: Toast }
```

`code` and its copy come from `DIG_ERRORS` in `lib/dig/copy.ts`:

| `code` | Status | `paused` | When / what to show |
| --- | --- | --- | --- |
| `no_key` | 503 | yes | No working Perplexity key. Show the "research is paused" state with `error`. Saved pools still work. |
| `cap_visitor` | 429 | yes | This visitor's daily digs are used up (resets midnight UTC). |
| `cap_global` | 429 | yes | The site's daily research budget is used up. |
| `no_brief` | 400 | no | Starting research on a gig without a brief. |
| `nothing_verified` | — | no | Not an HTTP error: a finished run with `status: "failed"`. Show exactly `run.error`: "Nothing verified. Check the research log, then re-dig." |
| `provider_timeout`, `rate_limited`, `bad_response` | — | no | Run failures (all three searches failed); show `run.error` and offer Re-dig. |
| `bench_stuck` | — | no | A refill run that found nothing (`dig.refill.error_code`); show `TOASTS.benchStuck()`. |
| `locked` | 409 | no | Skip/ice on a locked track (disable those buttons instead, as Krate did). |
| `pool_full` | 409 | no | Promote when every pool track is locked or 🔥'd. |
| `not_found` | 404 | no | Unknown or another visitor's gig/track/run, or a non-uuid id. |
| `needs_migration` | 503 | no | The Dig migration isn't applied in this database. Show "needs a database update"; the rest of the app works. |
| `internal` | 500 | no | Unexpected. |

`503 { code: "unconfigured" }` means no database at all (same treatment as `needs_migration`).

## Research status: `GET /api/dig/status`

Call on the brief screen (Krate's header dot and the "Build the 50" guard). Never errors.

```ts
{
  ai: boolean;                 // a Perplexity key is set
  paused: boolean;             // new research can't start (cache hits still can)
  code: "no_key" | "cap_visitor" | "cap_global" | "needs_migration" | null;
  reason: string | null;       // the "research is paused" copy
  remaining: { visitor: number; global: number };
  limits: { visitor: number; global: number } | null;
  resets_at: string | null;    // next midnight UTC
  model: string;               // e.g. "sonar-pro"
}
```

## Gigs and the brief

- `POST /api/gigs` `{ name, brief?, brief_settings?, gig_date?, … }` → `201 { gig }` (Phase 1 route). `name` is required: use `autoTitle(brief, theme)` from `lib/dig/brief.ts` when the DJ leaves it blank (Krate's rule, cut at a word boundary).
- `PATCH /api/gigs/[id]` also takes `brief_settings` (replaces the object).
- `brief_settings` (`BriefSettings`, validated by `briefSettingsSchema`): Krate's `theme`, `ageMin`/`ageMax` (18–60), `crowdType`, `decadeMin`/`decadeMax` (1950–2020, multiples of 10), `genres` (≤ 20), `energyMin`/`energyMax` (1–10), plus `popularity` (0 underground … 100 mainstream; 50 when unset), `wanted` (`[{ spotify_id?, title, artist, mix? }]`, ≤ 15: "tracks I already want", from the existing track search; researched first) and `vibe` (seed-flow answers). Only send keys the DJ touched.
- Composer helpers in `lib/dig/brief.ts`: `THEMES`, `CROWD_TYPES`, `GENRE_CHIPS` (Krate's 18 + Deep House + UK Garage), `EXAMPLE_BRIEFS` (Halloween — Krate's verbatim — Fourth of July, rooftop day party; each with settings), `settingsSummary(settings)` (Krate's mono summary line, "none set" when empty), `popularityLabel(n)`.
- `GET /api/gigs` → `{ gigs: (Gig & { dig: { pool_count, researching, cover } | null })[] }` (`cover`: the first pool track's artwork URL, for the gig card's blurred background). Krate polled the list every 3 s while any gig was researching.

### Seed one track (second way in)

Pure, in `lib/dig/vibe.ts`: `VIBE_QUESTIONS` (6 questions — room, slot, crowd, energy, vocals, era — each with `{ id, emoji, label }` options), `isVibeComplete(answers)`, and `vibeBrief(seedTrack, answers)` → `{ name, brief, brief_settings }`. Then `POST /api/gigs` with that, then `POST /api/gigs/[id]/research`. The seed goes in `wanted`, so it lands in the pool.

## Starting research: `POST /api/gigs/[id]/research`

No body. The server decides: a **dig** when the pool is empty, a **re-dig** (keeps 🔒 and 🔥) otherwise.

```ts
// 201 created, or 200 when a run was already going (that run is returned)
{ run: ResearchRunView; cached: boolean; dig: DigView }
```

`cached: true` = an identical brief (same text, settings and taste) was dug in the last 48 h; its candidates are reused with no web searches — this works even while research is paused. Errors: `no_brief`, `no_key`, `cap_visitor`, `cap_global`, `not_found`, `needs_migration`.

Krate's copy for the button: "Build the 50" / "Starting research…"; help text "Live web research with Perplexity. Takes about 1–3 minutes; tracks appear as they're verified." (about 20 s in mock mode). The re-dig button: "Re-dig (keeps 🔒 + 🔥)", hidden while a run is active.

## The gig page: `GET /api/gigs/[id]` (poll this)

```ts
{ gig: Gig; dig: DigView } | { gig: Gig; dig: null; dig_error: { code: string; error: string } }
```

**Polling:** every `POLL_MS` (2500 ms) while `dig.poll` is true (a run or refill is active); stop when false. Keep showing the last data during errors (Krate: "Your gig is safe; research keeps running on the server."). Polling also resumes a run whose worker died, so reopening a gig picks up where it left off.

```ts
interface DigView {
  run: ResearchRunView | null;     // latest dig/re-dig: status bar, stage, research log
  refill: ResearchRunView | null;  // latest bench refill: bench spinner, "Bench couldn't refill"
  pool: PoolTrack[];               // in position order
  bench: BenchTrack[];             // ranked, best first
  refilling: boolean;              // show the bench's "Filling…" / spinner
  pool_ordered: boolean;           // the pool is in set order (default for the Transitions switch)
  counts: { pool; bench; wildcards; fire; locked; target: 50 };  // Krate's "{n}/50 pool · {b} bench · {s} ✨ · {f} 🔥 · {l} locked"
  poll: boolean;
}

interface ResearchRunView {
  id: string;
  kind: "dig" | "redig" | "refill";
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  active: boolean;                 // queued or running
  stage: string;                   // e.g. "Checking BPM and key · 23/50 in the pool, 0 on the bench", "Pool ready"
  log: { at: string; level: "info" | "warn" | "error"; message: string }[];
  counts: { candidates; verified; rejected; pool; bench; wildcards };
  progress: { done: number; total: number };   // candidates checked / found
  notes: string | null;            // Krate's "Research notes"
  error_code: string | null;       // see Errors
  error: string | null;            // the copy to show
  cached: boolean;                 // reused an identical brief's research
  created_at; started_at; finished_at; lease_expires_at: string | null;
}
```

Status-bar mapping (Krate §3.5): active → spinner + `stage`; `failed` → `error` (for `nothing_verified`, the exact "Nothing verified. Check the research log, then re-dig."); otherwise "Pool ready". Empty pool while active: "Digging…" + "Three parallel web searches, then every candidate is checked against Spotify and MixInKey's BPM/key providers. Tracks land here as they are verified." While active with a partial pool, Krate showed `min(4, 50 − n)` skeleton rows.

Log lines name the track and which sources agreed, e.g. `✓ Amani Sol — Umoya: 122 BPM, 8A · high confidence. ReccoBeats: 122 BPM, 8A. Beatport agrees.`, `✗ Nova Reyes — Midnight Signal (Club Edit): not on Spotify`, `… → bench` for overflow.

### Tracks

`PoolTrack` and `BenchTrack` extend the shared `Track` (`lib/track.ts`):

```ts
interface DigTrack extends Track {   // Track: spotify_id, title, artist, album, mix, bpm, musical_key, camelot,
                                     // energy (0–1), danceability (0–1), genres, artwork_url, preview_url,
                                     // duration_ms, popularity, release_date, isrc, sources, confidence, provider
  id: string;                  // row uuid — use this in Dig routes
  position: number;
  year: number | null;
  reason: string | null;       // why it fits (the row's second line)
  note: string | null;         // confidence explanation (the confidence tooltip)
  confidence_score: number | null;   // 0–1
  is_wildcard: boolean;        // badge "✨ wildcard", tooltip "Deliberately outside your usual taste, still fits the brief."
  preview_provider: "spotify" | "deezer" | null;
  needs_analysis: boolean;     // only the web knew BPM/key; Essentia could check the preview
  label: string | null;        // record label
}
interface PoolTrack extends DigTrack { locked: boolean; reaction: "fire" | "keep" | null }
interface BenchTrack extends DigTrack { rank_score: number | null; rank_reason: string | null; origin: "research" | "recs" | "refill" | "demoted" }
```

- `sources`: web pages first (`{ kind: "web", label: "Beatport", url, bpm?, camelot? }` — show up to 2 as links, like Krate), then provider readings (`{ kind: "provider", label: "ReccoBeats", bpm, camelot }`, no url).
- `confidence`: `"high" | "medium" | "low"` (Krate's lime/amber/red dot); tooltip: "BPM/key confidence: {confidence}." + `note`. High now means a MixInKey provider and a second source agree.
- `energy` / `danceability`: 0–1; show them on cards when non-null (Krate's 10-bar meter is `round(energy × 10)`).
- **Previews:** `preview_url` is only set for Spotify previews. For `preview_provider: "deezer"` play through the existing `POST /api/deezer/preview` with `{ title, artist, isrc, duration_ms, spotify_id }` → `audio/mpeg` bytes (make an object URL). It works in mock mode (synthesized clips); `null` → "No preview available".
- Artwork in mock mode is same-origin SVG (`/api/mock/artwork/…`).

### Transition badges

`mixBadge(a, b)` from `lib/mix-badges.ts` between consecutive pool tracks (when the Transitions switch is on): `{ kind, label, tone: "good" | "ok" | "caution" | "hard", bpmDelta, keyRelation, tooltip }` or null (missing BPM/key). The seven labels and the exact thresholds are documented in that module.

## Reactions: `POST /api/gigs/[id]/pool/[trackId]/react`

```ts
{ reaction: "fire" | "keep" | "skip" | "ice" | null }   // null takes back a 🔥/👍 (Krate: clicking the active one)
→ 200 { dig: DigView; toast: Toast | null; replacement?: PoolTrack; refill_run_id?: string }
```

| Button (order 🔥 👍 👎 🧊) | Label · hint (tooltip "{label} · {hint}") | Effect | `toast` |
| --- | --- | --- | --- |
| 🔥 `fire` | Fire · Keep + find more like this | stays; learned +; bench re-ranked; a refill seeded by it | "Fire. Finding more like this for the bench." |
| 👍 `keep` | Keep · Keep, no effect on curation | stays | none (`null`) |
| 👎 `skip` | Skip · Remove, no effect on curation | removed; the bench's top track takes its place | "Skipped. Replaced from the bench." + replacement |
| 🧊 `ice` | Ice · Remove + find less like this | removed and replaced; learned −; bench re-ranked | "Iced. Replaced and steering away from that lane." + replacement |
| 👎/🧊 with an empty bench | | removed; pool at 49 until the refill tops it up | "Removed. Bench is empty, refilling now." + removed track |

Highlight `replacement` for 2.2 s (Krate). Locked tracks: disable 👎/🧊 (the API answers 409 `locked`). Errors include `toast` = "Could not apply reaction" (destructive) with the error as its description. When `dig.refilling` is true, poll until it's false; the refill's result is `dig.refill`.

## Lock, promote, order

- `POST /api/gigs/[id]/pool/[trackId]/lock` `{ locked: boolean }` → `{ dig, toast: null }`.
- `POST /api/gigs/[id]/bench/[trackId]/promote` `{ index?: number }` ("+ Pool" sends none = append; a drop on a row sends that row's index) → `{ dig, toast, demoted? }`. A full pool benches its last unlocked, un-🔥'd track: `toast` "Pool stays at 50" / "Benched: {artist} — {title}". Errors carry "Could not add" (destructive). A drop with an index marks the pool ordered.
- `POST /api/gigs/[id]/order` `{ ids: string[] }` (every pool row id, after a drag) or `{ sort: "current" | "bpm" | "energy" | "camelot" }` → `{ dig, toast: null }`. Labels from `POOL_SORTS` (`lib/dig/sort.ts`): "Current order", "By BPM, low to high", "By energy, warm-up to peak", "Around the Camelot wheel". Anything but `current` sets `pool_ordered`. `sortPool(tracks, sort)` is pure, for an optimistic reorder.

Every mutation returns the full `DigView` — replace your cached copy with it (Krate's pattern).

## Run detail and worker (rarely needed by the UI)

- `GET /api/dig/runs/[id]` → `{ run: ResearchRunView }` (also resumes a stalled run).
- `POST /api/dig/runs/[id]/tick` → `202 { accepted: true }` — the worker's own self-call; the UI never needs it.

## Taste profile

- `GET /api/taste` → `{ quiz: QuizQuestion[]; answers: { q1?: "a" | "b", … }; complete: boolean; quiz_completed_at: string | null; learned: { artists, styles, notes }; view: { leaningIn: { artists, styles }, steeringAway: { artists, styles }, notes } }`. Without a visitor id: empty defaults.
- `PUT /api/taste` `{ answers }` (all ten at the end of the quiz; a retake replaces them) → same shape + `toast` ("Saved. Every new dig is tuned to you." once complete, else null).
- `POST /api/taste/reset` → same shape (learned cleared, answers kept) + `toast` "Learned signals cleared".
- `QUIZ` (`lib/dig/taste.ts`) has Krate's prompts and the two options' labels and tags verbatim (cards show the first 3 tags, "This" / "Or that"). Krate showed the quiz on the first visit until all 10 were answered. Page title: "What MixInKey knows about you"; the learned card's sub-copy: "🔥 / 🧊 reactions move these scores. They are injected into every brief." `view` gives the top 12 "Leaning in" / "Steering away" (scores like +3 / −2) and the last 6 notes.

## Toasts

All in `TOASTS` (`lib/dig/copy.ts`), shaped `{ title, description?, variant?: "default" | "destructive" }` — routes return them ready to show. Krate allowed one toast at a time; allowing a short stack is fine.

## Mock mode for screenshots

- `pnpm dev:mock`: a dig streams into the pool over about 20 s (first track at ~2.5 s). `MOCK_LATENCY=0` makes it instant.
- Every visitor gets the demo gigs: **Blue Light Friday** (planned) already has a finished dig — 50 in the pool (one locked, two 🔥, three wildcards, high/medium/low confidence), 10 on the bench, a full research log. **Rooftop Day Party** is undug: run research on it.
- Paused states: `DIG_DAILY_CAP_PER_VISITOR=0` (cap_visitor), `DIG_DAILY_CAP_GLOBAL=0` (cap_global); `MOCK_FAIL=perplexity:401` makes research fail with `no_key`; `MOCK_FAIL=perplexity` (all searches fail → `bad_response`); `MOCK_FAIL=spotify` (nothing verifies → `nothing_verified`).
- Bench refills in mock mode come from the recommendation engine's own fixture catalog (its tracks have no Deezer preview in mock mode).
