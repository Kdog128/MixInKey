# UI audit: MixInKey `main` (ab1294e)

**Date:** 2026-12-10 · **Build:** mock mode (`MOCK_APIS=1`) at `main` ab1294e (after #68 "UI cleanup" and #50) ·
**Scope:** presentation only, no logic changes. Companion: `docs/DESIGN_SYSTEM.md` (draft 1).

## Skills used

| Skill | Source | Commit | Installed at |
|---|---|---|---|
| `frontend-design` (Anthropic) | github.com/anthropics/skills, `skills/frontend-design/SKILL.md` | `c82f95bc9d46711013adb11f692bcd915f559ce0` | release agent VM |
| `web-design-guidelines` (Vercel) | github.com/vercel-labs/agent-skills, `skills/web-design-guidelines/` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | release agent VM |

The Vercel skill now bundles its rules (`references/command.md`, pinned to vercel-labs/web-interface-guidelines
`434b7f91364665f2f733b310ec54809bf8f37937`, SHA-256 `d246b026…e0234`, verified) and says not to fetch them,
so no URL was fetched. `frontend-design` supplied the "AI-slop" checklist (gradient washes, identical
rounded cards, uppercase eyebrows, mono data labels, `A · B · C` meta strings, decorative motion,
big-number stat tiles); `web-design-guidelines` supplied the accessibility, focus, forms, motion and
content rules.

## Method

- **Pages (27 × 2 viewports):** Compatibility empty and with a pair (`/?a=KOj50yzxIMAZzu8nDgiRS0&b=GIvVmm1teYqj5AqRBGANuG`),
  Gigs list (`/gigs`, the Dig stage), New gig, three gig pages (digging / planned / reviewed), gig Prep (`/gigs/<id>#prep`),
  Venues, Venue detail, Set Planner empty and with a gig set (`/setlist?set=…&gig=…`), Prep, Perform, Perform mode,
  Chill mode, local crowd screen (`/perform/crowd`), Studio, Mashups, Favorites, Recommendations, History, Taste,
  party / request / crowd guest pages (real tokens minted in mock mode the way `qa/e2e/` does), 404.
  Festival and Review are not on `main` (both arrive with #31; code-level pass at the end).
- **Viewports:** 1440×900 (DPR 1) and 390×844 (DPR 2, touch), harness `qa/harness.mjs` (fixed clock, seeded RNG,
  reduced motion). Desktop mouse parked at (900, 450) before every capture so the hover-expanding rail stays collapsed.
- **Measured per page** (a Playwright crawl script on the release agent VM, not committed): every rendered text element's size, case and
  colour; **contrast from pixels** (text hidden, median background pixel under each text box, first 5 screens);
  interactive element sizes; **Tab through** each desktop page (pixel diff of every focus stop, focused vs blurred);
  coloured glows and purple/blue gradient fills in computed styles; overflow/clipping; elements under the 64 px rail.
- **Code counts:** `grep` over `components/ app/ lib/` (`*.ts, *.tsx`), 141 TSX files.
- **Evidence (not published):** per-page screenshots and metrics JSON on the release agent VM; screenshots for fixes go in each PR through the evidence upload.
- **Caveats:** full-page screenshots show the fixed artwork wall only behind the first screen (capture artefact,
  not a bug). Chromium's mobile emulation applies text autosizing, so type-scale numbers use desktop only.
  Contrast medians over the artwork wall vary a little with which covers load.

Headline numbers (desktop / phone): **28% / 36%** of sampled text below WCAG AA (584 of 2,091 / 544 of 1,500);
**18** distinct rendered font sizes, **38%** of text elements at 11 px or smaller; **182** touch targets under
24 px and **342** between 24 and 43 px on the phone; focus ring contrast **2.1:1**; **641** hard-coded hex colour
classes; the brand gradient on **221** surface call sites plus 30+ other places.

---

## Findings, ranked by user impact

| ID | Finding | Category | PR |
|---|---|---|---|
| UI-01 | Secondary text fails contrast everywhere | accessibility | D |
| UI-02 | Text is too small and uses 18 sizes; uppercase micro-labels | type & spacing | A |
| UI-03 | Touch targets too small on the phone (BPM taps in every row) | accessibility | D |
| UI-04 | The gradient is used far outside page identity; no primary action uses it | slop | B |
| UI-05 | No button hierarchy: no primary, 14 button recipes | components | B |
| UI-06 | Focus ring is 2.1:1 and comes in 11 variants; one invisible; no skip link | accessibility | D |
| UI-07 | Glow and decoration on everything | slop | B |
| UI-08 | Copy leaks implementation and repeats itself | slop | B |
| UI-09 | Phone rows squeeze and truncate the important text | layout & overflow | C |
| UI-10 | Text sits directly on the artwork wall; 5 page widths; a second page-header implementation | layout & overflow | C |
| UI-11 | Section headings are body-sized; 14 heading recipes | components | B |
| UI-12 | Six card fills, tinted twice, tokens unused; 641 hex classes | components | B |
| UI-13 | Chips, badges and emoji-as-icons are ad hoc | components | B |
| UI-14 | Six empty-state treatments; a 450 px empty chart | components | B |
| UI-15 | Spacing and radius scales have drifted | type & spacing | A |
| UI-16 | Infinite animations ignore reduced motion | accessibility | D |
| UI-17 | Form fields: 1.2:1 borders, 1.9:1 placeholders, placeholder reads as a value | accessibility | D |

---

### UI-01 · Secondary text fails contrast everywhere
- **Category:** accessibility · **Pages:** all 27 except the two crowd screens · both viewports.
- **What's wrong:** `--muted-foreground` is `oklch(0.55 0.04 265)` = #66728a, **3.8:1 on the typical card, 3.5:1 on the
  lightest** (AA needs 4.5:1). It is the colour of artists, meta lines, labels, helper text and units, at 10–14 px,
  in a dark booth. Opacity variants make it worse: `/80` 2.9:1, `/70` 2.5:1, `/60` 2.1:1, `/50` 1.9:1, `/40` 1.6:1.
- **Evidence:** pixel-measured: 584 of 2,091 text elements below AA on desktop (28%), 544 of 1,500 on the phone (36%);
  `text-muted-foreground` alone accounts for 383 / 426 of them, median 3.8:1 / 3.9:1. Worst: **1.49:1**, form hints
  `components/labeled-field.tsx:7` (`text-[11px] text-muted-foreground/70`, "Your venue notes stay private.");
  2.1:1 `app/setlist/page.tsx:692` ("(~6 min/track)", `/60`); 2.1:1 `components/cycle-indicator.tsx:106`
  ("Review", `/60`); 2.9:1 `components/guest/guest-page.tsx:163` (`text-foreground/35`); "Track 1" in `#a855f7` 4.3:1
  (`components/track-search.tsx:319`). Token at `app/globals.css:84`; 555 `text-muted-foreground` uses,
  44 `text-muted-foreground/40–80`, 106 `text-foreground/35–90` (17 opacity levels).
- **Fix:** `--muted-foreground: oklch(0.70 0.03 265)` (#959fb2, 6.9:1); add `--subtle-foreground: oklch(0.62 0.03 265)`
  (#7d8699, 5.0:1) for timestamps/units; replace every `text-muted-foreground/NN` and `text-foreground/NN` with one of
  `foreground / muted / subtle` (disabled text keeps `/40`). Coloured label text uses `#c084fc` not `#a855f7`.
  `.artwork-backdrop` already lifts muted to 0.76 (`app/globals.css:337`); drop that override once the token passes.

### UI-02 · Text is too small and uses 18 sizes; uppercase micro-labels
- **Category:** type & spacing · **Pages:** all; worst on gig pages, Set Planner, Compatibility · both viewports.
- **What's wrong:** 952 of 2,510 rendered text elements (38%) are ≤ 11 px; 574 are 10 px. 18 distinct rendered sizes
  (8, 8.5, 9.6, 10, 11, 12, 13, 14, 16, 18, 20, 24, 25.9, 30, 32, 36, 48, 60 px); Compatibility alone shows 11.
  Labels are 10 px uppercase with `tracking-widest` — 482 uppercase text elements, 374 on one gig page — which is
  both hard to read and the "tracked-out ALL-CAPS eyebrow above every heading" template tell.
- **Evidence:** class counts `text-[11px]` 172, `text-[10px]` 56, `text-[9px]` 3, `[13px]` 1, `[15px]` 1,
  `[0.8rem]` 1, `[2rem]` 1, plus 10 named sizes. `EYEBROW_CLASS` = `text-[10px] font-semibold uppercase
  tracking-widest` (`lib/ui-surfaces.ts:114`) used 85×, 40 inline copies. Camelot wheel SVG labels 8 / 8.5 px
  (`components/camelot-wheel.tsx`; 12 + 12 on Compatibility). Mono uppercase data labels in every pool row
  ("ENERGY 6", "DANCE 8", "#1 ON THE BENCH", `components/dig/dig-track-row.tsx`, `components/audio-feature-chips.tsx`).
- **Fix:** the scale in DESIGN_SYSTEM §1.2 (11 · 12 · 14 · 16 · 18 · 24 · 36/60 display). Add `--text-2xs: 0.6875rem`
  for data tags only; map `[9px]/[10px]/[11px]` → `text-2xs`, `[13px]` → `text-sm`, `[15px]` → `text-base`.
  `EYEBROW_CLASS` → `text-xs font-medium text-muted-foreground` (sentence case, no tracking); labels in sentence case
  ("Energy 6", "Bench #1"). Camelot labels ≥ 11 px or hide secondary labels below 360 px wheel width.

### UI-03 · Touch targets too small on the phone
- **Category:** accessibility · **Pages:** gig pages, Favorites, Set Planner, Perform mode, Recommendations, Compatibility · 390×844.
- **What's wrong:** 182 of 1,709 interactive elements are under 24 px in one dimension (WCAG 2.5.8 AA minimum), 342 more
  are 24–43 px (under the 44 px guideline). The biggest offender is in every track row: the BPM number is a
  tap-tempo trigger sized to its text, **21×16 px** (49×16 in Perform mode, 27×20 in Favorites) — 80 of them on one gig page.
- **Evidence:** `components/tap-tempo.tsx:139-147` (trigger is the inline text, `rounded-sm` only); RMX dismiss
  22×22 `components/rmx/rmx-panel.tsx:162-169` (`p-1` + 14 px icon); slider thumbs 16 px `components/ui/slider.tsx:63`
  (popularity, crowd age, decades, energy); text links 16 px tall ("All venues" `components/venues/gig-venue-card.tsx:55`,
  "Find mashups" `components/mashups/mashup-ideas.tsx:129`, "Venues", "Your taste profile →"); focusable source badges
  58×21 (`components/source-badges-footer.tsx`); pool preview play button `size-6` (`components/dig/dig-track-row.tsx:42`).
  Perform mode header icon buttons are 36 px (`components/perform-mode/perform-mode.tsx:399`, `size-9`).
- **Fix:** one rule in the button/tag primitives: `@media (pointer: coarse)` give every interactive element a ≥ 44 px
  hit area via an invisible `::after` (`absolute -inset-[max(0px,(44px-100%)/2)]`) without changing layout; for
  the tap-tempo trigger add `relative inline-flex min-h-6 px-1` plus the hit-area pseudo. Slider thumb 20 px visual /
  44 px hit. Perform mode icon buttons `size-11` on coarse pointers.

### UI-04 · The gradient is used far outside page identity, and not where it is allowed
- **Category:** slop · **Pages:** all · both viewports.
- **What's wrong:** owner rule: gradient only for (1) the page title, (2) the active nav item, (3) the page's primary
  action. Today it is on every card, every progress bar and slider, every pool row's chips, empty states, the stepper,
  and every nav icon (active or not) — while **no primary action uses it** (Build the 50, Build the set, Start Perform
  mode and Next all use the purple-tint `ACCENT_BUTTON_CLASS`). Rendered: up to 34 gradient-tinted elements per page
  (gig page), 26–27 on the other gig pages and Set Planner, 11 on Compatibility.
- **Evidence — allowed, keep:** `components/page-header.tsx:67` (title icon), `:70` (h1); `app/page.tsx:443-445`
  (Compatibility title); `components/perform-mode/perform-mode.tsx:220`, `components/chill-mode/chill-mode.tsx:135`,
  `components/guest/guest-page.tsx:99`, `app/not-found.tsx:21` (h1s); active nav `app/globals.css:290-300`.
  Owner call: logo `components/mixinkey-logo.tsx:36,41`.
- **Evidence — violations (fix):**
  - Surface tint on every card, inner card, field, title pill, back chip and secondary button: `COHESIVE_SURFACE_STYLE`
    `lib/ui-surfaces.ts:16-20` (+ aliases `:23-27`), 221 call sites in 67 files. *(Needs owner sign-off: the card
    becomes zinc-black instead of violet-black.)*
  - Gradient text not a page title: `components/perform-launcher/perform-session.tsx:129` (h2 set name);
    `components/perform-mode/perform-mode.tsx:413` ("Set done"); `components/chill-mode/chill-mode.tsx:225`
    ("That's the party"); `app/page.tsx:523` (12 px helper text, animated).
  - Gradient icons: `app/not-found.tsx:35` (13 link cards); empty states `app/gigs/page.tsx:75`,
    `components/prep/prep-overview.tsx:57`; inactive nav icons `components/app-sidebar.tsx:150`,
    `components/app-mobile-nav.tsx:165` *(nav is with the release agent — noted only)*.
  - Purple→blue fills: progress bars `components/plan/rekordbox-import.tsx:373`, `components/prep/library-panel.tsx:65`,
    `components/prep/file-analysis.tsx:96`, `components/perform-mode/track-panels.tsx:107`,
    `components/chill-mode/chill-now-playing.tsx:93`, `components/studio/track-slot.tsx:277`,
    `components/dig/preview-player.tsx:162`, `components/dig/taste-quiz.tsx:70`, `components/dig/research-bar.tsx:152`,
    `components/dig/seed-track-flow.tsx:106`; slider range `components/ui/slider.tsx:54`; feature-chip meters
    `components/audio-feature-chips.tsx:13` (2 per pool row, ~100 per gig page); stepper current dot
    `components/cycle-indicator.tsx:14`; waveform stroke and loading line `components/waveform-peek.tsx:97-100, 108`.
  - Washes: guest page top glow `components/guest/guest-page.tsx:46`; Camelot halo `app/globals.css:312-327`.
  - Not brand gradient, keep: energy cool→warm encodings (`components/energy-arc/arc-legend.tsx:26`,
    `components/plan/arc-shape-picker.tsx:23-27`, `components/energy-arc/arc-chart.tsx:315`), deck colours
    (`components/perform/deck-strip.tsx:107`), the ground `.app-texture` (`app/globals.css:371`).
- **Fix:** one `--gradient-brand-text` and one `--gradient-brand-fill` (DESIGN_SYSTEM §2.5). Flat zinc surface in
  `COHESIVE_SURFACE_STYLE` (one constant fixes 221 sites). Progress/slider/meter fills → solid `--accent`. Empty states
  → lucide icon in `--subtle-foreground`. Add `Button variant="primary"` with the fill gradient and use it once per page
  for the four actions above (Build the 50 `components/dig/brief-composer.tsx:151`, Build the set
  `components/plan/gig-plan-card.tsx:138`, Start Perform mode `components/perform-launcher/perform-session.tsx:145`,
  Next `components/perform-mode/perform-mode.tsx:335`) and the one main action on each other page. Add a CI grep
  allowlist so new uses fail review.

### UI-05 · No button hierarchy: no primary, 14 button recipes
- **Category:** components · **Pages:** all · both viewports.
- **What's wrong:** 236 raw `<button>`s; the shadcn `components/ui/button.tsx` is imported **0** times. The two shared
  recipes are near-identical (`ACCENT_BUTTON_CLASS` purple tint, 55 uses; `SECONDARY_BUTTON_CLASS` neutral that turns
  purple on hover, 86 uses), so the main action of a page doesn't stand out. Set Planner's toolbar shows three colour
  treatments in one row (green Save, purple Perform this set, neutral rest).
- **Evidence:** `lib/ui-surfaces.ts:91-105`; 11 local button constants: `components/tracklist-import.tsx:15`,
  `components/energy-arc.tsx:26`, `components/compatibility-card.tsx:571`, `components/rmx/rmx-panel.tsx:23`,
  `components/perform/live-sync-panel.tsx:21`, `components/chill-mode/chill-mode.tsx:22`,
  `components/plan/add-to-set-button.tsx:10`, `components/dig/dig-track-row.tsx:19`, `app/recommendations/page.tsx:39`,
  `components/studio/mashup-editor.tsx:29, 37`; 13 copies of the accent at `/30 /10` with `text-xs` or `text-[11px]`
  in 12 files. Heights rendered: 24, 28, 30, 32, 36, 40, 48 px; labels 11/12/14 px; weights 500/600.
- **Fix:** rebuild `components/ui/button.tsx` variants as `primary` (gradient) / `secondary` / `ghost` / `destructive`,
  sizes `sm 32 · md 40 · lg 48` (DESIGN_SYSTEM §5.1); point `ACCENT_BUTTON_CLASS` → secondary (or primary where it is
  the page action) and `SECONDARY_BUTTON_CLASS` → `buttonVariants({variant:"secondary"})`; delete the 11 locals.

### UI-06 · Focus ring is 2.1:1 and comes in 11 variants; one is invisible; no skip link
- **Category:** accessibility · **Pages:** all · 1440×900 (keyboard).
- **What's wrong:** every focus stop changed visibly (370 non-nav stops tabbed), but the ring is `#a855f7` at 50%
  = **2.1:1** against the card (WCAG 1.4.11 needs 3:1); fallback is the browser's 1 px auto outline in the same 50%
  colour (`outline-ring/50`, `app/globals.css:128`; 120 of 370 stops). Studio's two drop zones show **nothing** on focus.
  Keyboard users Tab through **13 nav links** before reaching content on every page.
- **Evidence:** `focus-visible:ring-[#a855f7]/50` 76×, plus `/30` (1.5:1) 3×, `/40`, `/60`, `/70`, `ring-ring/50` 4×,
  `ring-3` 3×, `ring-[3px]`, `focus:` (not `-visible`) on fields `lib/ui-surfaces.ts:107`. Invisible:
  `components/studio/track-slot.tsx:78-106` (`sr-only` file input, label has no `focus-within` style; compare
  `components/plan/rekordbox-import.tsx:190`, which has it). No skip link in `app/layout.tsx` / `components/app-shell.tsx`.
- **Fix:** global `:focus-visible { outline: 2px solid #c084fc; outline-offset: 2px }` (6.9:1), delete the per-component
  rings; `has-[:focus-visible]:outline` on the Studio label; "Skip to content" link as the first focusable element
  targeting `<main id="main">`.

### UI-07 · Glow and decoration on everything
- **Category:** slop · **Pages:** all · both viewports.
- **What's wrong:** five decorative layers sit behind every page (texture sheens, artwork wall, two blurred 500 px
  blobs, grain); on top, coloured glows on titles, nav, buttons, chips, dots and rows. The `frontend-design` test —
  "spend your boldness in one place" — fails: the artwork wall is the memorable thing, and everything else competes.
- **Evidence:** 46 `shadow-[0_0_…]`/`drop-shadow-[…]`/inline glows in 32 files (the 28 px title-pill glow
  `COHESIVE_TITLE_SHADOW`, `lib/ui-surfaces.ts:70`, renders on 21 of 27 pages); blobs
  `components/page-ambient-background.tsx:5-18` (`filter: blur(60px)`); hover glows
  `components/compatibility-card.tsx:306, 312, 768`, `components/setlist-recommended-next.tsx:144`; selected-state
  glows `components/plan/arc-shape-picker.tsx:52`, `components/dig/taste-quiz.tsx:92`, `components/dig/seed-track-flow.tsx:127`,
  `components/visualizer/visuals-panel.tsx:13`; pool FAB `components/dig/pool-board.tsx:252`; slider thumb
  `components/ui/slider.tsx:63`; status dots `components/dig/research-bar.tsx:13-14`.
- **Fix:** remove coloured glows (keep one neutral elevation shadow for floating layers); remove the two blobs
  (the wall already gives the page its depth); selected state = accent border + fill, no glow. Keep the live
  indicators that carry meaning (Perform mode "playing" row) as a solid accent border.

### UI-08 · Copy leaks implementation and repeats itself
- **Category:** slop · **Pages:** Compatibility, Set Planner, Favorites, History, Recommendations, New gig, gig pages · both.
- **What's wrong:** DJs see the tech stack and vendor names; generated reasons repeat what the row already shows;
  labels describe the UI instead of the content.
- **Evidence:** "Next.js · Spotify API · Supabase · Essentia.js" footer on 5 pages (`components/source-badges-footer.tsx:127`,
  used at `app/page.tsx:544`, `app/setlist/page.tsx:958`, `app/favorites/page.tsx:148`, `app/history/page.tsx:220`,
  `app/recommendations/page.tsx:241`); "Saved to Supabase ✓" / "Updated in Supabase ✓" / "Save to Supabase"
  (`app/setlist/page.tsx:150, 588, 1023, 1074, 1108`); "Live web research with Perplexity"
  (`components/dig/brief-composer.tsx:157`); "Live APIs · 6 sources" as a results section on Compatibility; every
  pool row repeats "deep house at 121 that suits a Friday at The Blue Light" (genre + BPM are already in the row);
  "GENRE / STYLE CHIPS" label on New gig; meta strings joined with middle dots on most cards.
- **Fix:** keep provider attribution (Spotify requires it) as one quiet "Data from Spotify, Deezer, …" line; drop the
  stack line. "Saved" / "Updated" / "Save set". "Researches the web; takes 1–3 minutes". Pool reason: show only the
  part that isn't already in the row (the brief match), or hide behind the row's details. Label "Genres".

### UI-09 · Phone rows squeeze and truncate the important text
- **Category:** layout & overflow · **Pages:** gig pages, History, Compatibility, Set Planner · 390×844.
- **What's wrong:** no page overflows horizontally (document width = 390 everywhere), but rows keep desktop
  layouts and truncate the content people came for.
- **Evidence:** research status ("Pool ready · 50/50 pool · 10 bench · 3 ✨ · 2 🔥 · 1 locked") wraps into a 70 px
  column over 6 lines beside its buttons (`components/dig/research-bar.tsx:97-98`, `flex-1 min-w-0` next to a
  non-wrapping button group); History titles cut to 11–14 characters ("Two Step Ro…", "Pirate Radio S…") by the
  two-cover column; Compatibility pair header "Tension W…" / "Pirate Ra…"; Set Planner toolbar wraps to three rows
  of six buttons; the planned gig page is **13,361 px** tall (≈16 screens) because each of 50 pool rows is ~180 px.
- **Fix:** research bar: status `basis-full sm:basis-auto`, buttons below on phone. History: one 40 px cover pair
  stacked above, titles full width, `line-clamp-2`. Compatibility pair: stack the two tracks. Set Planner: primary
  action + overflow menu on phone. Pool rows on phone: one line of meta, reactions in the row's trailing edge,
  `content-visibility: auto` on rows.

### UI-10 · Text on the artwork wall; five page widths; a second page header
- **Category:** layout & overflow · **Pages:** Studio, gig pages, Compatibility, all · both.
- **What's wrong:** #68 moved page meta into the title pill, but some text still sits directly on the moving cover
  wall (contrast varies with the cover behind it: 3.6:1 measured on Studio). Page columns use five widths, so the
  title pill jumps position between pages. Compatibility re-implements the page header.
- **Evidence:** `app/studio/page.tsx:132-135` ("Runs on this device…"); gig meta eyebrow and brief
  `components/dig/dig-section.tsx:22-33`; widths `max-w-3xl` (12 pages via `PAGE_CONTENT_CLASS`, `lib/ui-surfaces.ts:50`),
  `max-w-5xl` (`app/setlist/page.tsx:650`, `app/taste/page.tsx:9`), `max-w-2xl`/`max-w-6xl` (`app/page.tsx:425`), `max-w-7xl`
  (`components/gigs/gig-detail.tsx:59`); own title pill `app/page.tsx:79, 435-447` (`COMPATIBILITY_TITLE_PILL_CLASS`).
  Minor: Chill mode's now-playing card covers the wheel's 2A/3A segments at 1440×900.
- **Fix:** put those lines inside the first card (or the pill's `meta`); three widths (3xl / 5xl / 7xl, Compatibility
  → 5xl); Compatibility uses `PageHeader`.

### UI-11 · Section headings are body-sized; 14 heading recipes
- **Category:** components · **Pages:** all · both.
- **What's wrong:** page title 24 px, then section headings at 14 px — the same size as body text, separated only by
  weight and a purple icon, so long pages (gig page, Set Planner) have no scannable structure.
- **Evidence:** 41 `h2`s with 14 class strings; most common `text-sm font-semibold tracking-wide` (16×);
  `EYEBROW_CLASS` used as an `h2` 7× (e.g. pool title `components/dig/pool-board.tsx:189`); 19 `h3`s with 8 strings.
  Collapsible section header `components/collapsible-section.tsx:100-107` (purple icon + 14 px tracked title).
- **Fix:** `SectionHeader` (DESIGN_SYSTEM §5.5): `h2 text-base font-semibold`, muted 16 px icon, optional one-line
  description, actions right. Use it in `CollapsibleSection` and the `Section` helpers.

### UI-12 · Six card fills, tinted twice, tokens unused; 641 hex classes
- **Category:** components · **Pages:** all · both.
- **What's wrong:** "the dark zinc card" is actually six recipes; inner cards repeat the outer card's tint (double
  gradient); the theme tokens exist but nothing uses them, so every colour is a literal.
- **Evidence:** fills: `COHESIVE_SURFACE_STYLE` 221, `bg-white/[0.03–0.1]` 65, `bg-black/N` 36, `bg-zinc-950/N` 23,
  `bg-popover` 22, `bg-muted` 21, hex `#08070f/#05040a/#0f0f14` 4; guest cards `rounded-3xl bg-white/[0.03]`
  (`components/guest/guest-page.tsx:104`). Unused tokens (`app/globals.css:66-120`): `--card`, `--surface*`,
  `--brand-*`, `--compatible`, `--incompatible`, `--chart-*` (0 class uses). Literals: 641 hex classes in 97 files,
  87 distinct hex values (`#a855f7` 420×, `#c084fc` 140×, `#3b82f6` 37×) while `--primary` is a different purple (#945ff9).
  `components/ui/card.tsx` imported 0 times. Inner-card padding: 11 variants.
- **Fix:** DESIGN_SYSTEM §2.1/§2.3: `--surface-card / --surface-raised / --surface-field / --surface-overlay`, accent
  tokens wired into `@theme`; `Card`/`InnerCard` from `components/ui/card.tsx`; codemod `[#a855f7]` → `accent`,
  `[#c084fc]` → `accent-text`; delete unused tokens.

### UI-13 · Chips, badges and emoji-as-icons are ad hoc
- **Category:** components · **Pages:** New gig, gig pages, Set Planner, Compatibility · both.
- **What's wrong:** pill soup: 38 genre/theme/example chips on New gig alone; 47 hand-rolled `rounded-full
  text-[10|11px]` badges; emoji used as icons next to lucide icons and SVG sparklines.
- **Evidence:** `components/ui/badge.tsx` imported 0 times; toggle chip `components/dig/chip.tsx` (good base);
  status tones `components/mix-badges.tsx:9-14` (the consistent one). Emoji as icons: arc shapes 🌅🔥⛰️🎡✏️
  (`lib/plan/auto-build.ts:72-76`, rendered `components/plan/arc-shape-picker.tsx:60` beside a gradient sparkline),
  `components/dig/seed-track-flow.tsx:132`, "✨ wildcard" `components/dig/dig-track-row.tsx:58`, "Re-dig (keeps 🔒 + 🔥)"
  `components/dig/research-bar.tsx:142`. Reactions 🔥👍👎🧊 (4 per row, 200 on a gig page) are the product's vocabulary
  and labelled (`components/dig/reaction-buttons.tsx`) — keep.
- **Fix:** `Badge` (status tones) and `Chip` (toggle) as the only two pill components (DESIGN_SYSTEM §5.3); arc shapes
  use the sparkline alone with a text label; replace ✨/🔒 in labels with words or lucide icons.

### UI-14 · Six empty-state treatments; a 450 px empty chart
- **Category:** components · **Pages:** Gigs, Prep, Set Planner, Recommendations, Chill mode, Compatibility · both.
- **Evidence:** gradient icon at 50% (`app/gigs/page.tsx:75`, `components/prep/prep-overview.tsx:57`); animated
  gradient helper text (`app/page.tsx:523`); centred `py-8` (`app/recommendations/page.tsx:187`); left-aligned muted
  line (most, e.g. `components/venues/venue-detail.tsx:228`); `text-[11px]` (`components/prep/export-dialog.tsx:164`);
  `text-foreground/60` (`components/chill-mode/chill-queue.tsx:72`). Empty Energy Arc on `/setlist` is a ~450 px
  frame with one line ("Add tracks to see your set's energy flow").
- **Fix:** one `EmptyState` (icon · title · one line · optional secondary button, DESIGN_SYSTEM §5.4); collapse the
  empty arc to the empty state's height.

### UI-15 · Spacing and radius scales have drifted
- **Category:** type & spacing · **Pages:** all.
- **Evidence:** 70 distinct padding classes over 16 steps; 249 of 835 paddings are half steps (`0.5/1.5/2.5/3.5`);
  23 gap classes, `gap-1.5` 133× and `gap-2.5` 42× used for layout. Radii: `full` 145, `lg` 82, `xl` 79, `md` 60,
  bare `rounded` ~29, `2xl` 21, `sm` 6, `3xl` 3, `4xl` 1, `none` 1, plus `rounded-[3px]`, `[4px]`,
  `[min(var(--radius-md),10|12px)]`.
- **Fix:** 4 px grid with steps 1·2·3·4·6·8·12, half steps only inside controls; radii `lg / xl / 2xl / full`
  (DESIGN_SYSTEM §1.3–1.4). Change the shared constants first (`PAGE_SECTION_CARD_CLASS`, `COHESIVE_INNER_CARD_CLASS`),
  then sweep.

### UI-16 · Infinite animations ignore reduced motion
- **Category:** accessibility · **Pages:** all (title shimmer), Set Planner (save toast).
- **Evidence:** `gradient-text-flow` 5 s infinite on every title and nav icon (`app/globals.css:246-269`) and
  `save-success-glow` 2 s infinite (`app/globals.css:182-217`) have no `prefers-reduced-motion` rule; 13
  `motion-reduce:` uses in the codebase; pulsing gradient line `components/waveform-peek.tsx:108`.
- **Fix:** static gradient by default (also answers UI-04/07); wrap any remaining loop in
  `@media (prefers-reduced-motion: no-preference)`; the toast glow runs once.

### UI-17 · Form fields: weak boundaries and placeholders
- **Category:** accessibility · **Pages:** New gig, Set Planner, Venues, gig pages, Compatibility · both.
- **Evidence:** field border `border-border` = white 8% → **1.2:1** against the card (`lib/ui-surfaces.ts:107`;
  1.4.11 needs 3:1 for a control's only boundary); placeholders `muted-foreground/50` **1.9:1**; the track search's
  rotating real-name placeholder ("Peggy Gou", "Calvin Harris") is `zinc-400/90` = 6.4:1, so it reads as a typed
  value (`components/track-search.tsx:494-498`); no `color-scheme: dark` on `<html>` (`app/layout.tsx:54`) so native
  date/select chrome isn't themed.
- **Fix:** `--border-control: oklch(1 0 0 / 36%)` (3.3:1) for fields and unselected toggles; placeholder in
  `--subtle-foreground` with an "e.g." prefix; `color-scheme: dark` in `globals.css`.

---

## Proposed PRs (presentation only, no logic changes)

Suggested merge order: **D → A → B → C** (D is token-level and fixes the most users; A and B touch the same
files, so A first keeps B's diff readable). Each PR re-runs the audit crawl before/after.

**PR A · Type & spacing** — UI-02, UI-15
- `app/globals.css` `@theme`: `--text-2xs`; `lib/ui-surfaces.ts`: `EYEBROW_CLASS`, `PAGE_SECTION_CARD_CLASS`,
  `COHESIVE_INNER_CARD_CLASS` paddings; codemod `text-[9|10|11px]`, `[13px]`, `[15px]`, `[0.8rem]`, `[2rem]`;
  radius sweep; sentence-case labels; Camelot label floor.
- Done when: ≤ 9 rendered sizes on desktop, 0 text < 11 px, 0 `uppercase` outside the logo.

**PR B · Components** — UI-04, UI-05, UI-07, UI-08, UI-11, UI-12, UI-13, UI-14
- `components/ui/button.tsx` (primary/secondary/ghost/destructive, sm/md/lg), `badge.tsx`, `card.tsx`; new
  `SectionHeader`, `EmptyState`; flat `COHESIVE_SURFACE_STYLE`; remove glows/blobs; progress/slider/meter fills solid;
  gradient allowlist grep in CI; copy fixes. Too big for one review? Split B1 (surfaces + gradient + glow, mostly
  `lib/ui-surfaces.ts` and 15 small files) and B2 (button/badge/section/empty-state adoption).
- Needs owner sign-off first: card tint removal (UI-04), logo gradient.
- Done when: gradient grep only hits the allowlist; 0 coloured glows; 1 button recipe per variant.

**PR C · Layout & overflow** — UI-09, UI-10
- `components/dig/research-bar.tsx`, `app/history/page.tsx`, Compatibility pair header and `app/page.tsx` →
  `PageHeader`, Set Planner toolbar overflow menu, `app/studio/page.tsx`, `components/dig/dig-section.tsx`,
  pool row phone layout, three page widths.
- Done when: no text element directly on the wall; History/Compatibility titles untruncated at 390 px for ≤ 30 chars.

**PR D · Accessibility** — UI-01, UI-03, UI-06, UI-16, UI-17
- `app/globals.css` (`--muted-foreground`, `--subtle-foreground`, `--ring`, `--border-control`, global
  `:focus-visible`, reduced-motion rules, `color-scheme`); replace `text-*-foreground/NN`; coarse-pointer hit areas
  (tap-tempo, rmx dismiss, slider thumb, Perform header buttons, text links); skip link; Studio drop-zone focus.
- Done when: 0 sampled text < 4.5:1 (large < 3:1); 0 targets < 24 px on 390×844; ring ≥ 3:1; every Tab stop visible.

---

## Review (#31, `murmur/phase-8-hardening` @ 83f63e1) — code-level pass only

Audit with screenshots when #31 lands (`/review`, `/gigs/<id>/review`, `/review/graveyard`, `/festival`).
Files read: `components/review/*` (9), `components/graveyard/*` (3), `components/festival/*` (2), the four pages.

- **R-1 (rebase blocker, small):** #68 deprecated `PageHeader`'s `description` (taglines removed; `meta` is for facts
  and renders inside the pill, truncated to one line). #31 passes taglines: `components/review/review-overview.tsx:34`,
  `components/graveyard/graveyard-page.tsx:85`; facts at `components/review/gig-review.tsx:106` → switch to `meta`.
- **R-2:** inherits UI-01/02/04/12: 22 `text-[10|11px]`, `EYEBROW_CLASS` 17×, `cohesiveCardStyle()` on every section
  and stat (`gig-review.tsx:109, 185, 199, 210`; `review-overview.tsx:55, 79, 107, 121, 165`;
  `festival/match-results.tsx:66, 120, 151`; `graveyard-page.tsx:91, 142, 166`). Fixed for free if PRs A/B change
  the shared constants rather than call sites.
- **R-3:** empty state with a 50%-opacity gradient icon `review-overview.tsx:69` → `EmptyState`.
- **R-4:** stat tiles `gig-review.tsx:172-193` are the big-number/small-label template; the detail line is `truncate`
  with the reaction breakdown only in `title` → let it wrap; sentence-case 12 px labels.
- **R-5:** section `h2` at `text-sm` (`gig-review.tsx:200-202`) → `SectionHeader`.
- **R-6:** copy "this site's database can't store perform logs yet" (`gig-review.tsx:110`) → "Saved in this browser
  only, so other devices won't see this set."
- **R-7:** graveyard fog (`app/globals.css` on the branch) has a reduced-motion guard — good; it adds a purple radial
  wash (another UI-04 case).

## Fixed by #68 or dropped

- "TRACK 1" shown as "ACK 1" at 1440×900: not a layout bug — the rail expands to 256 px as an overlay on hover and
  Playwright's mouse starts at (0, 0). With the mouse parked, 0 text elements sit under the 64 px rail on all 27 pages.
- Page taglines under titles (text on the wall) — removed by #68 (`meta` inside the pill).
- 40 px purple grid overlay — removed by #68 (`components/page-ambient-background.tsx`).
- Document title "DJ Mix Compatibility" / `generator: v0.app` — fixed by #68 (`app/layout.tsx`).
- Sidebar height/scrollbar and the phone sheet — with the release agent; not proposed here. Noted only: every inactive
  nav icon is gradient-filled and animated (UI-04), group labels are 10 px uppercase at `muted-foreground/70` (2.5:1).

## Addressed by Kdog128/MixInKey#109 (calmer look)

Owner request: "make it less AI sloppy". Measured on the #109 mock build; `docs/DESIGN_SYSTEM.md` marks each change `#109:`.

- **UI-04 (gradient):** the gradient now appears only on the allowlist, static, as DESIGN_SYSTEM §2.5 sets out. The
  page title and the active nav item use it, and so does `PRIMARY_BUTTON_CLASS` on Build the 50, Build the set,
  Perform this set, Start Perform mode, Next and Find vocals/instrumentals. The owner chose this over the no-gradient
  version on #109. The card tint is gone (`COHESIVE_SURFACE_STYLE` is flat `var(--card)`). All 14 purple→blue fills,
  the slider range and the stepper dot are solid `#a855f7`. The animated gradient text and icons, the guest wash and
  the Camelot halo are removed. Not done: a CI grep allowlist.
- **UI-05 (buttons), partly:** a `primary` variant exists (`PRIMARY_BUTTON_CLASS`) and the main actions above use it.
  `SECONDARY_BUTTON_CLASS` hover is neutral. The local button recipes are not consolidated. Studio's local
  `PRIMARY_BUTTON_CLASS` is renamed `PREVIEW_BUTTON_CLASS` so it no longer shadows the shared one.
- **UI-07 (glow):** purple/blue glows removed (28 class sites plus `COHESIVE_TITLE_SHADOW`, `COHESIVE_ENERGY_SHADOW`,
  `.nav-icon-active-surface`, the row-highlight glow, the energy-arc card glow and the toggle glows). The
  texture, grain and blobs are gone from `AppShell`, Perform mode and the guest page. Kept: status LEDs and the
  crowd reaction flashes.
- **UI-08 (copy), partly:** "Saved to Supabase ✓" / "Save to Supabase" / "… in Supabase" are now "Set saved" /
  "Save set". The tech-stack line and rainbow "Live APIs" badges are now one `SourcesCredit` line.
- **UI-01 (contrast), partly:** `--muted-foreground` went from `oklch(0.55 0.04 265)` to `oklch(0.66 0.01 270)`,
  6.2:1 on the new card (was 3.8:1). Set Planner BPMs pass `qa/contrast.mjs` (3.8:1 → 7.4:1). The opacity variants
  (`/50`–`/80`) are not swept.
- **UI-10:** Compatibility uses `PageHeader`, so there is no second header implementation. The artwork wall is at 7%
  opacity (was 22%).
- **UI-11, partly:** section-header icons are `--muted-foreground`, and `tracking-wide` is dropped from the 32
  `text-sm font-semibold` titles. They are still body-sized.
- **UI-12, partly:** one card fill, no double tint, and the unused `--brand-*` tokens are deleted. Hex classes are
  not swept.
- **UI-14, partly:** the gradient empty-state icons and the animated helper text are gone.
- **UI-16:** both infinite animations (`gradient-text-flow`, `save-success-glow`) are deleted.
- **Nav (release agent's note above):** inactive nav icons are plain grey Lucide icons. The active item is a static
  gradient square with a white icon and a gradient label, with no animation.
