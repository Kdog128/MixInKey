# `lib/plan/` — Plan (Phase 3)

Pure modules behind the Plan stage: turning a gig's pool into a set, and helping the DJ shape it. Everything here is deterministic and unit-tested; the UI is in `components/plan/`, the routes in `app/api/plan/` (recommendation candidates) and `app/api/gigs/[id]/pool/import` (Rekordbox into a pool).

| Module | What | Used by |
| --- | --- | --- |
| `transition.ts` | `transitionCost(a, b)`: one number for a mix (badge tone + key distance + tempo jump); `isRoughTransition` (Hard Transition or a key clash). | everything below |
| `auto-build.ts` | `autoBuild(pool, { shape, length, curve?, seed? })`: the scored search below. `arcTarget`, `ARC_SHAPES`, `peakCurve`, `shapeForVibe`, `scoreOrder`. | the gig page's "Build a set from this pool" (`components/plan/gig-plan-card.tsx`), the planner's "reorder for the peak hour" fix |
| `pacing.ts` | `pacingAlerts(set, { thresholds, gig })`: set / BPM / key fatigue runs and time awareness, each with a suggested fix and the kind of track that would break the run. `parseThresholds`, `DEFAULT_THRESHOLDS`, `THRESHOLD_LIMITS`. | the planner's pacing chips (`components/plan/pacing-alerts.tsx`); Perform mode (Phase 5) |
| `gap-fill.ts` | `roughTransitions(set)`, `bridgeCandidates(from, to, candidates)`: bridges that make both halves smooth, pool/bench before the recs engine. | "Fill the gaps" (`components/plan/gap-fill.tsx`) |
| `fits.ts` | `rankFits(last, candidates)`: "Tracks that would fit your set" — Perfect Match first, Hard Transitions out, BPM direction, 🔥 artists up, 🧊 out. | `components/plan/fit-recommendations.tsx` |
| `client.ts` | Browser glue: `fetchRecsCandidates` (`POST /api/plan/candidates` → `lib/recs-client.ts`) and shape conversions. | the panels |

Candidates for gap filling and "Tracks that would fit" come from the linked gig's pool and bench, then from the recommendation engine through `lib/recs-client.ts` (the recs agent owns discovery: the cache, Last.fm similar tracks, playlists). These modules only filter and order what they're given.

## Auto-build: the objective

A cost; lower is better. For an ordered set t₁…tₙ:

```
cost = 8  · Σᵢ (levelᵢ − targetᵢ)²          arc fit, per slot
     + 1  · Σᵢ transitionCost(tᵢ, tᵢ₊₁)      transition quality
     + 0.6 · Σᵢ wheelCost(tᵢ, tᵢ₊₁)          "Around the Camelot wheel" only
     + 3  · (🔥 tracks left out)              inclusion (locked tracks: always in)
     + 1  · Σ same artist within 3 slots      variety (1 adjacent, ⅔, ⅓)
     + 30 · |total − target| / target         length in minutes only
```

- **level** — a track's intensity within the pool, 0–1: 0.65 × BPM + 0.35 × energy, each scaled to the pool's range.
- **target** — the arc shape's height at the middle of the track's time in the set (durations count; unknown = 6 min).
  - Slow burn: 0.1 → a peak of 0.95 at 85% → a short landing.
  - Bangers from minute one: 0.96 at the opening, flat 0.86, the last tenth easing to 0.7 (so a calm track the set must hold closes it rather than opening it).
  - Peak in the middle: 0.15 + 0.85 · sin(πx)^1.5.
  - Around the Camelot wheel: a gentle 0.3 → 0.75 build, plus `wheelCost`: a +1 step clockwise 0, same number 0.4, a step back 1, anything else 1.2.
  - Custom: the DJ's points, evenly spaced, linearly interpolated.
- **transitionCost** — mix badge tone (good 0, ok 0.35, caution 0.7, hard 1.5) + 0.5 × (100 − Camelot score)/100 + 0.5 × min(|Δ BPM|, 12)/12; 0.8 when a BPM or key is unknown.

## Auto-build: the search

1. **Greedy start:** slot by slot, the unused track with the lowest added cost (arc fit + transition from the previous track + variety); locked tracks are placed once only enough slots remain for them; in minutes mode it stops when one more track would land further from the length. 🔥 tracks get no pull here (it would put a calm 🔥 track in the first slot of a bangers set); the search swaps them in where they fit.
2. **Local improvement** over swap, 2-opt reversal, insertion, swap-with-an-unused-track and (minutes mode) add/drop: 4 annealed chains of 10 000 seeded random moves from the greedy start (a worse order is accepted with probability e^(−Δ/T), T 1 → 0.02), then exhaustive strict-improvement passes from the best order seen. The best order seen is returned and the greedy start is the first one seen, so **the result is never worse than the greedy start** (tested for 5 shapes × 5 lengths × 3 seeds). Transition costs are precomputed for every pool pair.

Judgment calls (`qa/LOG.md`): plain hill climbing stalled in greedy dead ends (2–16 improving moves), annealing fixed that; the duration weight is 30 because at 10 a 90-minute bangers set stopped at 77 minutes rather than take a calmer track.

### Measured on the demo pool

"Blue Light Friday" (50 tracks, 116–138 BPM, one locked, two 🔥 — `plan.fixture.ts`), seed 1, this VM:

| Shape | Length | Greedy | Final | Δ | Where it improved | Set | Seeds 1–5 | Time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Slow burn | 12 tracks | 12.66 | 5.00 | −60% | arc 3.87 → 1.47, transitions 2.79 → 2.54, 🔥 6 → 0, variety 0 → 1.00 | 12 · 70 min · 0 rough | 5.00–5.82 | 29–35 ms |
| Slow burn | 90 min | 14.63 | 5.36 | −63% | arc 2.75 → 2.19, transitions 5.00 → 2.73, 🔥 6 → 0, length 0.55 → 0.11 | 15 · 90 min · 0 rough | 5.36–6.06 | 35–37 ms |
| Bangers from minute one | 12 tracks | 15.46 | 13.43 | −13% | transitions 6.19 → 3.46 (arc 3.27 → 3.97; both calm 🔥 tracks stay out) | 12 · 59 min · 0 rough | 13.04–13.77 | 22 ms |
| Bangers from minute one | 90 min | 21.75 | 16.56 | −24% | transitions 7.08 → 5.74, 🔥 6 → 3, variety 1 → 0, length 0.84 → 0.09 | 17 · 90 min · 0 rough | 16.56–18.04 | 23–24 ms |
| Peak in the middle | 12 tracks | 12.82 | 6.70 | −48% | arc 1.95 → 1.61, transitions 4.87 → 4.09, 🔥 6 → 0 | 12 · 65 min · 0 rough | 6.06–7.34 | 35 ms |
| Peak in the middle | 90 min | 10.66 | 7.17 | −33% | transitions 5.35 → 4.16, 🔥 3 → 0 | 16 · 90 min · 0 rough | 7.17–8.35 | 46 ms |
| Around the Camelot wheel | 12 tracks | 12.18 | 7.29 | −40% | transitions 4.53 → 2.18, arc 3.09 → 2.64, 🔥 3 → 0 (wheel 1.56 → 1.80) | 12 · 73 min · 0 rough | 6.08–7.59 | 23–24 ms |
| Around the Camelot wheel | 90 min | 11.61 | 9.90 | −15% | 🔥 3 → 0, length 0.77 → 0.08 | 14 · 90 min · 1 rough | 7.63–9.90 | 27 ms |
| Custom (default curve) | 12 tracks | 11.49 | 4.76 | −59% | arc 1.64 → 1.26, transitions 3.84 → 2.83, 🔥 6 → 0 | 12 · 67 min · 0 rough | 4.46–5.06 | 25–26 ms |
| Custom (default curve) | 90 min | 11.99 | 5.35 | −55% | 🔥 6 → 0, length 1.06 → 0.24, transitions 3.66 → 3.23 | 16 · 91 min · 0 rough | 5.35–6.98 | 31 ms |

The "seeds" column is the spread of final costs over seeds 1–5: the search is a heuristic, so another seed ("Another take" in the UI) can land a little better or worse; every one beats its greedy start.

## Pacing thresholds

Defaults: set fatigue > 15 min at peak (the arc's own peak band, `peakThreshold` in `lib/arc-colors.ts`); BPM fatigue > 30 min within ±2 BPM; key fatigue > 25 min within 1 step of the wheel; the peak on time within 20 min of the gig's peak hour. The DJ changes them in the planner (saved per browser, `mixinkey:pacing-thresholds`); `parseThresholds` clamps stored values to `THRESHOLD_LIMITS`.
