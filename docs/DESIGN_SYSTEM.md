# MixInKey design system (draft 1)

Status: first draft, derived from what `main` (ab1294e, after #68) actually renders and ships.
Owner rules it encodes: dark zinc cards stay; the purple-to-blue gradient stays but is reserved for
**page identity** (page title, active nav item, the page's one primary action). Everything else
uses the neutral system below. Companion audit: `qa/UI_AUDIT.md` (finding ids `UI-xx`).

**Update, Kdog128/MixInKey#109 (calmer look):** flat zinc cards, no coloured glows, solid accent
fills, plain Lucide icons, a lighter `--muted-foreground`, `PageHeader` on Compatibility, and no
infinite animations are now implemented. `#109:` marks what changed. **Open owner decision:** #109
also takes the gradient off the three page-identity uses (§2.5), so the app has no brand gradient.
Either this rule changes to "no gradient", or a static gradient comes back on the page title, the
active nav item and the primary action.

How numbers were taken: class counts are `grep` over `components/ app/ lib/` (`*.ts, *.tsx`).
Contrast ratios are WCAG 2.x, computed from the token values and from pixels sampled on the
mock build at 1440×900 and 390×844 (text hidden, median background pixel under each text box).
"Card" below means the rendered card surface, typically rgb(24 16 42); range rgb(9 9 16) to rgb(36 23 53).

**Deviation markers:** `DEV:` = where current code differs from the token, with a pointer.

---

## 1. Foundations

### 1.1 Typeface

| Role | Family | Notes |
|---|---|---|
| UI and display | Geist (`--font-sans`) | Set in `app/layout.tsx:11`. |
| Numbers that are compared (BPM, key, time, scores) | Geist Mono (`--font-mono`) or Geist + `tabular-nums` | 87 `font-mono` uses today. |

Rule: mono is for **values**, not for labels. `DEV:` mono is used for labels such as
"#1 ON THE BENCH", "ENERGY 6", "TRACK POOL · 50/50" (Dig pool rows, `components/dig/dig-track-row.tsx`).

Weights: 400 body, 500 labels/buttons, 600 headings, 700 page title and Perform display only.
Current: `font-semibold` 232, `font-medium` 120, `font-bold` 24, `font-normal` 8.

### 1.2 Type scale

Derived from the most-used sizes. Everything below 12 px collapses into one 11 px step.

| Token | Size / line height | Use | Today (class count) |
|---|---|---|---|
| `text-2xs` (new, `--text-2xs: 0.6875rem`) | 11 / 16 | Data tags only (key, BPM unit, chip counts). Never uppercase. | `text-[11px]` 172, `text-[10px]` 56, `text-[9px]` 3 |
| `text-xs` | 12 / 16 | Meta lines, captions, field labels, helper text | 318 |
| `text-sm` | 14 / 20 | Body, buttons, list primary text | 292 |
| `text-base` | 16 / 24 | Section headings (h2), dialog body | 37 |
| `text-lg` | 18 / 28 | Card titles that lead a page section, guest page h2 | 28 |
| `text-2xl` | 24 / 32 | Page title (h1) desktop; `text-xl` (20) on phone | 19 (+12 `text-xl`) |
| `text-4xl` / `text-6xl` | 36 / 60 | Perform and Chill mode display only (read from a metre away) | 6 / 3 |

`DEV:` 17 distinct font-size classes are in use (10 named + 7 arbitrary: `text-[9px]`, `[10px]`,
`[11px]`, `[13px]`, `[15px]`, `[0.8rem]`, `[2rem]`), plus SVG labels at 8 and 8.5 px in the Camelot
wheel (`components/camelot-wheel.tsx`). Map: `[9px]`/`[10px]`/`[11px]` → `text-2xs`;
`[13px]` → `text-sm`; `[15px]` → `text-base`; `[0.8rem]` → `text-xs`; `[2rem]` → `text-4xl`.

Headings: one `h1` per page (page title). Section headings are `h2` at `text-base font-semibold`.
`DEV:` 41 `h2`s use 14 different class strings; the common one is `text-sm font-semibold`
(the same size as body text, so sections don't read as sections). `#109:` dropped its `tracking-wide`.

Letter-spacing: none on body; `tracking-tight` on h1 and display only. `DEV:` `tracking-wide/
wider/widest` 75 uses, mostly on the uppercase eyebrow.

Case: sentence case everywhere. No uppercase labels. `DEV:` `EYEBROW_CLASS`
(`lib/ui-surfaces.ts:114`, 10 px, uppercase, `tracking-widest`, muted) has 85 uses plus 40 inline copies.

### 1.3 Spacing scale (4 px grid)

| Token | px | Use | Today |
|---|---|---|---|
| `1` | 4 | icon-to-text inside chips | `gap-1` 86 |
| `2` | 8 | default inline gap, list row gap | `gap-2` 238 (most used) |
| `3` | 12 | control padding-x, gap between related blocks | `gap-3` 157, `px-3` 98 |
| `4` | 16 | inner card padding, gap between cards in a section | `gap-4` 76, `px-4` 59, `p-4` 22 |
| `6` | 24 | section card padding (desktop), gap between sections | `p-6`, `gap-6` |
| `8` | 32 | gap between page sections (`PAGE_CONTENT_CLASS gap-8`) | |
| `12` | 48 | page top padding | `py-12` |

Half steps (`0.5`, `1.5`, `2.5`, `3.5`) are allowed **only inside controls** (button/chip
vertical padding) where a 4 px step can't hit the target height.
`DEV:` 249 of 835 padding classes are half steps; `gap-1.5` (133) and `gap-2.5` (42) are used for
layout gaps. 70 distinct padding classes, 23 distinct gap classes in use.

Section card padding: `p-5 md:p-6` (`PAGE_SECTION_CARD_CLASS`, `lib/ui-surfaces.ts:54`) → `p-4 md:p-6`.
Inner card padding: one value, `px-4 py-3`. `DEV:` inner cards use 11 different paddings
(`px-3 py-2.5`, `p-4`, `p-3`, `px-2.5 py-2`, …).

### 1.4 Radii

`--radius: 0.5rem` (`app/globals.css`; `#109:` was 0.75rem). Four radii plus full:

| Token | px | Use | Today |
|---|---|---|---|
| `rounded-md` | 6.4 | buttons and fields (`ACCENT_BUTTON_CLASS`, `SECONDARY_BUTTON_CLASS`, `FIELD_CLASS`) | |
| `rounded-lg` | 8 | inner cards, list rows (`COHESIVE_INNER_CARD_CLASS`) | 82 |
| `rounded-xl` | 11.2 | page section cards (`COHESIVE_CARD_CLASS`), popovers, sheets | 79 |
| `rounded-2xl` | 14.4 | legacy section cards still styled inline | 21 |
| `rounded-full` | — | toggle chips, status badges, avatars, dots, slider thumbs. **Not buttons.** | 145 |

`DEV:` also `rounded-md` 60, bare `rounded` ~29, `rounded-sm` 6, `rounded-3xl` 3, `rounded-4xl` 1,
`rounded-[3px]`, `rounded-[4px]`, `rounded-[min(var(--radius-md),10|12px)]`. Fold `md`/`sm`/bare
into `lg` (controls) or `full` (tags); `3xl` (guest page cards, `components/guest/guest-page.tsx:104`) → `2xl`.

---

## 2. Colour

### 2.1 Surfaces

| Token | Value | Rendered | Use |
|---|---|---|---|
| `--ground` | `--background` `oklch(0.12 0.004 270)` #050607, flat, under the artwork wall at 7% opacity (`#109:` texture, sheens, grain, grid and glow blobs removed) | #050607 | Page background behind everything |
| `--surface-card` | `--card` `oklch(0.165 0.005 270)` #0d0e11, opaque, no blur (`#109:` implemented as `COHESIVE_SURFACE_STYLE`) | #0d0e11 | Section cards (the "dark zinc card") |
| `--surface-raised` | **proposed** `rgb(255 255 255 / 0.04)` over the card | +4% white | Inner cards, list rows, stat boxes |
| `--surface-field` | `rgb(9 9 11 / 0.8)` (`NEUTRAL_FIELD_SURFACE_CLASS`, `lib/ui-surfaces.ts:34`) | rgb(9 9 13) | Inputs, selects, search |
| `--surface-overlay` | **proposed** `oklch(0.17 0.01 285)` opaque | ≈ #1c1b22 | Popovers, menus, dialogs, phone sheet |
| `--border` | `oklch(1 0 0 / 8%)` (`globals.css:91`) | 1.22:1 on card | Decorative dividers and card outlines only |
| `--border-control` | **proposed** `oklch(1 0 0 / 36%)` | 3.3:1 on card | Input and unselected toggle boundaries (WCAG 1.4.11) |

`#109:` `COHESIVE_SURFACE_STYLE` is now `background-color: var(--card)`, so all 221 call sites are flat
zinc; the nested-card double tint is gone and the unused `--brand-*` tokens are deleted. Before #109 the
cards were `COHESIVE_SURFACE_STYLE` (`lib/ui-surfaces.ts:16-20`): `rgba(0,0,0,.7)` **plus a
135° purple→blue→purple gradient tint** (`rgba(168,85,247,.18) → rgba(59,130,246,.08) →
rgba(168,85,247,.12)`), applied inline 221 times in 67 files, and stacked again on inner cards
(double tint). Under the owner's rule this is gradient outside page identity; the proposal keeps
the dark card and drops the tint (see audit UI-01; needs owner sign-off because every card shifts
from violet-black to zinc-black). Other card fills in use: `bg-white/[0.03..0.1]` 65,
`bg-black/N` 36, `bg-zinc-950/N` 23, `bg-popover` 22, `bg-muted` 21, hex `#08070f/#05040a/#0f0f14` 4.

`DEV:` the shadcn tokens `--card` (#04060b), `--surface`, `--surface-raised`, `--surface-overlay`,
`--brand-purple`, `--brand-blue`, `--compatible`, `--incompatible`, `--chart-1..5` are defined in
`app/globals.css:66-120` but have **0** class uses; the app paints with inline styles and hex
classes instead. Either wire them to the values above or delete them.

### 2.2 Text

Ratios are against the rendered card (typical rgb(24 16 42) / lightest rgb(36 23 53)). The proposed flat zinc
card (§2.1, renders ≈ rgb(20 20 25)) gives the same ratios within ±0.05; on `--surface-raised` muted is 6.3:1 and subtle 4.6:1.

| Token | Value | On card | On lightest card | Use |
|---|---|---|---|---|
| `--foreground` | `oklch(0.95 0.01 265)` #ebeef5 | 15.8:1 | 14.5:1 | Primary text, titles |
| `--muted-foreground` | `oklch(0.66 0.01 270)` #909299 (`#109:`; proposed `oklch(0.70 0.03 265)`) | 6.2:1 on #109's card | — | Secondary text: artist, meta, descriptions, labels |
| `--subtle-foreground` (new) | **proposed** `oklch(0.62 0.03 265)` #7d8699 | 5.0:1 | 4.6:1 | Tertiary: timestamps, units, counts |
| disabled | `--foreground` at 40% | 3.4:1 | — | Disabled controls only (exempt from 1.4.3) |
| `--accent-text` | `#c084fc` | 6.9:1 | 6.4:1 | Links, selected-state text |

`DEV:` today `--muted-foreground` is `oklch(0.55 0.04 265)` = #66728a: **3.8:1 on the typical card,
3.5:1 on the lightest** (fails AA 4.5:1 for the 10-14 px text it is used for; 555 uses).
Its opacity variants are worse: `/80` 2.9:1, `/70` 2.5:1, `/60` 2.1:1, `/50` 1.9:1, `/40` 1.6:1 (44 uses).
`text-foreground/35..90` adds 12 more levels (106 uses). 17 distinct text-opacity levels → 3 tokens.
`#a855f7` as text is 4.6:1 on the typical card, 4.25:1 on the lightest: use `#c084fc` for text.

### 2.3 Accent (solid, not gradient)

One accent colour for **state**, never decoration:

| Token | Value | Use |
|---|---|---|
| `--accent` | `#a855f7` | Selected/checked fill at 20%, selected border at 60%, slider thumb, progress fill |
| `--accent-text` | `#c084fc` | Text on accent tint, links |
| `--ring` | `#c084fc` | Focus ring (§4) |

`DEV:` `--primary` is `oklch(0.62 0.22 295)` (#945ff9) but the code uses hard-coded `#a855f7` 420×,
`#c084fc` 140×, `#3b82f6` 37×, `#d8b4fe` 22×, `#e9d5ff` 9×, `#93c5fd` 9× (641 hex classes in 97 files,
87 distinct hex values). Map them to `--accent`, `--accent-text`, `--ring`.

### 2.4 Status

From the most consistent current pattern (`components/mix-badges.tsx:9-14`):

| Tone | Text | Fill | Border | Use |
|---|---|---|---|---|
| success | `emerald-300` | `emerald-500/10` | `emerald-400/35` | Compatible, saved, owned |
| info | `sky-300` | `sky-500/10` | `sky-400/35` | Neutral notes |
| warning | `amber-300` | `amber-500/10` | `amber-400/35` | Energy boost, sleep warning |
| danger | `red-300` | `red-500/10` | `red-400/35` | Errors, destructive |

`DEV:` `--compatible`/`--incompatible` tokens unused; palette classes used directly
(emerald 109, red 84, amber 50, sky 23, rose 12, fuchsia 6). Errors use `text-red-400` and
`text-destructive` interchangeably.

### 2.5 The gradient

**Definition (one canonical gradient, two forms):**

```css
/* text: page title, active nav label */
--gradient-brand-text: linear-gradient(90deg, #c084fc 0%, #60a5fa 100%);
/* fill: primary button, active nav icon ring. White text on it: 5.4:1 / 5.2:1 */
--gradient-brand-fill: linear-gradient(135deg, #9333ea 0%, #2563eb 100%);
```

Static. If it animates at all, only under `@media (prefers-reduced-motion: no-preference)`.

**The three allowed uses:**

1. **Page title**: the `h1` in `PageHeader` (`components/page-header.tsx:70`), and the h1s that stand in
   for it (Compatibility `app/page.tsx:445`, Perform/Chill mode titles, guest page, 404). The icon
   beside the title may share it.
2. **Active nav item**: the active sidebar/bottom-bar item's icon and label. Inactive items are neutral
   (`--muted-foreground` icons).
3. **The page's primary action**: one button per page/dialog (Build the 50, Build the set, Start
   Perform mode, Next in Perform mode, Find mashups…), `--gradient-brand-fill` with white text.

Everything else (progress bars, sliders, chips, empty states, cards, stepper dots, loading lines,
sparklines) uses `--accent` solid or neutral. Data encodings (energy cool→warm, deck colours, arc
segments) are not the brand gradient and stay.

**Open decision (#109).** #109 removes every brand gradient, including the three allowed uses
above: page titles are plain `text-foreground`, the active nav item is a filled grey square, and
no button uses the fill. The owner reviews #109 with that look; if the page-identity rule stays,
the follow-up adds `--gradient-brand-text`/`--gradient-brand-fill` (static) to `PageHeader`, the
active nav item and one primary button per page.

`#109:` the three definitions below are deleted. Before #109 there were **three** definitions: the flowing text gradient `#c084fc → #60a5fa → #a78bfa
→ #60a5fa → #c084fc`, 200% wide, animated 5 s infinite (`app/globals.css:236-269`, no reduced-motion
rule); fills `#a855f7 → #3b82f6` (14 sites); the surface tint (`lib/ui-surfaces.ts:19`,
`app/globals.css:290-300`). No primary button uses the gradient today, and every inactive nav icon
does. Full list of violations: audit UI-01.

### 2.6 Glow

No coloured glows. Elevation is the surface step (card → raised → overlay) plus one shadow for
floating layers: `0 8px 24px rgb(0 0 0 / 0.45)`.
`#109:` the purple/blue glows are gone (title, nav, energy arc, rows, buttons, slider thumb, toggles,
cycle dot, Camelot legend dot, guest page wash). Kept as functional signals: live-status LEDs, the
crowd reaction flashes and the reaction meter pulse. Before #109: 46 coloured glow shadows in 32 files (`shadow-[0_0_Npx_rgba(168,85,247,…)]`,
`COHESIVE_TITLE_SHADOW`, `COHESIVE_ENERGY_SHADOW`, `.nav-icon-active-surface`, `.camelot-wheel-glow`,
`save-success-glow` keyframes).

---

## 3. Layout

- Page column: `PAGE_CONTENT_CLASS` (`lib/ui-surfaces.ts:50`), `max-w-3xl` for reading/form pages.
  Two wider widths only: `max-w-5xl` for workspaces (Set Planner, Taste, Compatibility) and
  `max-w-7xl` for boards (gig page pool + bench). `DEV:` Compatibility uses `max-w-2xl`/`max-w-6xl` (`app/page.tsx:425`).
- Page header: `PageHeader` everywhere: plain `h1`, optional back link above, optional fact line (`meta`)
  below. `#109:` Compatibility uses it too; the pill is gone.
- Text never sits directly on the artwork wall: anything below the page header goes in a card.
- Phone: content clears the bottom bar (`pb-[calc(4.25rem+env(safe-area-inset-bottom))]`, `components/app-shell.tsx`);
  fixed/floating buttons sit above it.

---

## 4. Focus

One ring for every interactive element:

```css
:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }   /* --ring: #c084fc */
```

`#c084fc` is 6.9:1 on the card and 7.5:1 on the ground (WCAG 1.4.11 needs 3:1).
Inside clipped containers (list rows, tabs) use `outline-offset: -2px`.
`DEV:` today: `focus-visible:ring-2 ring-[#a855f7]/50` (76×) = **2.1:1**; the global fallback
`outline-ring/50` (`app/globals.css:128`) gives a 1 px 50% ring = 2.1:1; plus `/30` (1.5:1), `/40`,
`/60`, `/70`, `ring-ring/50`, `ring-3`, `ring-[3px]`, and `focus:` (not `focus-visible:`) on fields
(`FIELD_CLASS`, `lib/ui-surfaces.ts:107`). 11 variants.

---

## 5. Components

All of these exist today as class-string constants in `lib/ui-surfaces.ts` or as copies. The shadcn
primitives in `components/ui/` (`button.tsx`, `badge.tsx`, `card.tsx`, `input.tsx`) are imported
**0** times. Proposal: make `components/ui/button.tsx`, `badge.tsx`, `card.tsx` the single source and
have the `lib/ui-surfaces.ts` constants re-export their variant classes during migration.

### 5.1 Button

| Variant | Look | When | Today |
|---|---|---|---|
| `primary` | `--gradient-brand-fill`, white text, no border | The page's one main action | none exists; "primary" actions use the purple-tint `ACCENT_BUTTON_CLASS` |
| `secondary` | `bg-white/[0.06]`, `border --border-control`, foreground text; hover `bg-white/10` | Every other action | `SECONDARY_BUTTON_CLASS` (86 uses); `#109:` hover is neutral (`white/4%`), no longer purple |
| `ghost` | no fill/border, muted text → foreground on hover | Toolbars, row actions, "Expand all" | ad hoc |
| `destructive` | `red-500/10` fill, `red-300` text, `red-400/35` border | Delete, archive, end set | mixed |
| `accent-quiet` (retire) | purple tint `#a855f7/15` + `#c084fc` text | — | `ACCENT_BUTTON_CLASS` (55 uses, 23 files) + 13 copies at `/30 /10` with `text-xs`/`text-[11px]` |

Sizes (height / padding-x / text):

| Size | Desktop | Touch (`pointer: coarse`) |
|---|---|---|
| `sm` | 32 / 12 / `text-xs` | 44 min hit area (pad with an invisible `::after`) |
| `md` (default) | 40 / 16 / `text-sm` | 44 |
| `lg` | 48 / 20 / `text-base` | 48 (Perform mode transport) |
| `icon-sm` / `icon` | 32 / 40 square | 44 |

All: `rounded-lg`, `font-medium`, icon 16 px with `gap-2`, the focus ring from §4, disabled = 40% opacity + `cursor-not-allowed`.
`DEV:` heights in use: 24, 28, 30, 32, 36, 40, 48 px; `text-[11px]`/`text-xs`/`text-sm` labels;
`font-semibold` vs `font-medium`; 11 local button constants (`STUDIO_BUTTON_CLASS`,
`PRIMARY_BUTTON_CLASS`, `ACTION_CLASS` ×2, `ADD_TO_SET_BUTTON_CLASS`, `BUTTON_CLASS`,
`ICON_BUTTON_CLASS` ×2, `HEADER_BUTTON`, `ACTION_BUTTON_CLASS`, `QUIET_ACTION_CLASS`); list in audit UI-05.

### 5.2 Card

| Part | Spec |
|---|---|
| Section card | `--surface-card`, `border --border`, `rounded-2xl`, `p-4 md:p-6`, `gap-4` between children |
| Header row | section header (§5.5) left, actions right, `items-center` |
| Inner card / row | `--surface-raised`, `border --border`, `rounded-xl`, `px-4 py-3` |
| Stat box | inner card; label `text-xs muted` above value `text-2xl font-semibold tabular-nums` |

`DEV:` see §2.1 and §1.3.

### 5.3 Chip and badge

| Kind | Spec | Today |
|---|---|---|
| Toggle chip (filter, genre, theme) | `min-h-8` (44 on touch), `px-3`, `text-xs font-medium`, `rounded-full`; off: `border --border-control`, muted text; on: `--accent`/20 fill, `--accent`/60 border, `--accent-text` | `components/dig/chip.tsx` (good base; hover turns purple when off) |
| Status badge | `h-6`, `px-2`, `text-2xs font-medium`, `rounded-full`, status tone (§2.4) | `mix-badges.tsx` tones; 47 other ad hoc `rounded-full text-[10|11px]` spans |
| Data tag (key, BPM) | `h-6`, `px-1.5`, `text-2xs` mono, `rounded-md`→`rounded-lg`, `bg-white/[0.06]` | "4A", "128 BPM" pills in rows |

Emoji are content (guest reactions, the 🔥/🧊 reaction vocabulary), not icons: an emoji always sits
next to a text label or has one as its accessible name. Icons are lucide, 16 px, `currentColor`.

### 5.4 Empty state

One pattern, inside the card that would hold the content:

```
[lucide icon 20px, --subtle-foreground]
Title          text-sm font-medium foreground      ("No gigs yet")
One line       text-sm muted                       (what to do)
[secondary button, optional]
```

Centered, `py-8`. No gradient, no opacity-50 icons, no gradient text.
`DEV:` four treatments today (`#109:` removed the gradient icons at 50% opacity on Gigs and Prep, and
the animated gradient helper text on Compatibility):
centred `py-8` muted (`app/recommendations/page.tsx:187`), left-aligned muted line (most),
`text-[11px]` muted (`components/prep/export-dialog.tsx:164`), `text-foreground/60`
(`components/chill-mode/chill-queue.tsx:72`); the empty Energy Arc is a ~450 px empty frame
with one line of text (`/setlist`).

### 5.5 Section header

```
[lucide icon 16px, --muted-foreground]  Title (h2, text-base font-semibold foreground)   [actions →]
Description (optional, text-sm muted, one line)
```

`DEV:` `text-sm font-semibold` (`#109:` icon now `--muted-foreground`, `tracking-wide` dropped)
(`components/collapsible-section.tsx`, 16 h2s); `EYEBROW_CLASS` used as an h2 7×.

### 5.6 Field

`--surface-field`, `border --border-control`, `rounded-lg`, `h-10 px-3 text-sm`, placeholder
`--subtle-foreground`, label above (`text-xs font-medium muted`, sentence case, a real `<label>`).
`DEV:` `FIELD_CLASS` (`lib/ui-surfaces.ts:107`) uses `border-border` (1.2:1), `focus:` not
`focus-visible:` and a `/20` ring; placeholders at `muted-foreground/50` (1.9:1); the track search's
rotating placeholder is `zinc-400/90` (6.4:1), so it reads as a typed value.

### 5.7 Toggle (switch) and segmented control

Switch: 36×20 track, off `bg-white/15`, on `--accent`; thumb white; label to the left, whole row
clickable. Segmented: `rounded-lg` container `bg-white/[0.04]`, selected segment `bg-white/10`
foreground text (not purple).

### 5.8 Motion

Motion answers an action (open, expand, confirm). No infinite decorative loops. Everything respects
`prefers-reduced-motion`. `#109:` `gradient-text-flow` (5 s infinite) and `save-success-glow`
(2 s infinite) are deleted, and the save toast is a 200 ms fade. `DEV:` 13 `motion-reduce:` uses
in the whole codebase.
