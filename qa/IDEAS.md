# Ideas outside the roadmap

Ground rule 9: build what's listed, and park everything else here. One line each, with why. Newest phase first; each line names where it was noticed. Phase 9's final report picks the top 5.

## Noticed in Phase 0

### Product
- **A "Mock data" badge in mock mode** instead of the "Live APIs" footer badges (`components/source-badges-footer.tsx`): screenshots and demos run on fixtures shouldn't claim live providers. (BASELINE)
- **Set duration from real track lengths.** The Set Planner estimates a flat "~6 min/track" (`app/setlist/page.tsx`); Spotify search already returns `duration_ms`, so length minus a typical mix overlap would be closer, and Phase 5's mix cue needs it anyway. (pair 03)
- **A styled 404 page.** MixInKey has no `app/not-found.tsx`, so it shows Next's default; Krate's was an unreadable light-theme scaffold. A dark page in the app's style with links back into the cycle. (KRATE_SPEC §13.4)
- **House, UK garage and Afro house tags in the taste quiz.** Krate's quiz tags are EDM/open-format heavy; extra tags (2-step vs 4x4, speed garage, amapiano log drums, organic vs tech Afro house) would steer research for how the owner actually plays. The brief asks for Krate's 10 questions verbatim, so this would be additive. (KRATE_SPEC §13.9)
- **Show Essentia's own confidence** (key strength, BPM confidence) next to a detected value, so the user can judge whether to accept it over a provider's. The clean mock clips detect exactly, but real previews are mixed music. (BASELINE, mock-mode fidelity notes)
- **Name the DJ from settings everywhere it appears** (exports, share pages, crowd screen) instead of hard-coding it; Krate hard-codes "DJ KYN" in its header while its export setting is configurable. (KRATE_SPEC §13.5)
- **Rekordbox Device Library (USB `export.pdb`) export** straight to a stick for the XDJ-XZ. Out of scope: the format is undocumented and reverse-engineered; the XML import → Rekordbox → USB route covers it honestly. (brief workflow)

### Engineering
- **One mock catalog for both tracks.** In mock mode What's Next answers from the recs engine's own fixtures (`lib/recs/mock/`), so its picks don't match the shared catalog's search, covers or previews. Sharing `lib/mock/catalog.ts` (and `lib/mock/env.ts` for `isMockMode`, as `qa/RECS_HANDOFF.md` suggests) would close the gap. Recs-owned; raised on Kdog128/MixInKey#2. (Phase 0 mock smoke)
- **Per-request forced failures in mock mode** (e.g. an `x-mock-fail` header honoured only when `MOCK_APIS=1`), so Phase 8's e2e can fail one provider per test without restarting the server with a new `MOCK_FAIL`. (MOCK_FAIL design)
- **Load `@vercel/analytics` only on Vercel** (`process.env.VERCEL`), not on every production build: `next start` locally and in CI logs a 404 and a console error on every page. (BASELINE console errors)
- **`getBpmCompatibility` in `lib/camelot.ts` treats any tempo ratio under 2.1 as half-time.** Found by the recs agent (`qa/RECS_HANDOFF.md`); the engine works around it. Phase 1's `lib/camelot.ts` tests should pin the intended behaviour before anyone changes it, since Compatibility scores depend on it. (RECS_HANDOFF)
- **A "reset demo data" action in mock mode** (or `MOCK_SEED` per visitor via a query flag), so a reviewer can get back to the seeded state without clearing localStorage or restarting with `MOCK_DB_FILE` removed. (mock DB)
