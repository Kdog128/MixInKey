# Ideas (out of scope for now)

Ideas that came up during the build but aren't part of any phase. Newest first.

- **Profiles per night at a venue** (Phase 13; noticed in the residency seed). A residency's Thursday and Friday crowds can differ more than two venues do. Group the learned profile by weekday (or by promoter night) when a venue has enough reviewed gigs, and let the brief start from the matching night.

- **Ticket links and sold-out flags in the gigs feed** (Phase 14). The brief's optional fields are venue, date, time and a flyer link; a `ticket_url` and a `sold_out` flag per publication would let the DJ site show "Get tickets" or "Sold out" without editing the site. Additive to the feed (`version` stays 1).

- **A hosted public gigs page** (Phase 14). `/feeds/<token>` could render the same feed as a page in the app's style, for DJs without their own site, linkable from a bio. The JSON and iCal already carry everything it needs.

- **Pro DJ Link bridge for the XDJ-XZ** (Phase 10). Playing from USB sticks, the XDJ-XZ reports which deck is on air, the loaded track, BPM and beat position over Pro DJ Link (Ethernet), not USB-MIDI. A small companion app on the laptop, on the same network as the unit, could read it with an open-source Pro DJ Link library (Beat Link, prolink-connect) and relay it to MixInKey over a local WebSocket. Then Live sync would follow club sets exactly, using track IDs instead of LOAD guesses. Out of scope: it needs a native app, and the protocol is reverse-engineered and undocumented.

- **A "Mock data" badge in mock mode** (Phase 0; noticed in BASELINE). Replace the "Live APIs" footer badges (`components/source-badges-footer.tsx`) in mock mode: screenshots and demos run on fixtures shouldn't claim live providers.

- **Set duration from real track lengths** (Phase 0; noticed in pair 03). The Set Planner estimates a flat "~6 min/track" (`app/setlist/page.tsx`); Spotify search already returns `duration_ms`, so length minus a typical mix overlap would be closer, and Phase 5's mix cue needs it anyway.

- **A styled 404 page** (Phase 0; noticed in KRATE_SPEC §13.4). MixInKey has no `app/not-found.tsx`, so it shows Next's default; Krate's was an unreadable light-theme scaffold. A dark page in the app's style with links back into the cycle.

- **House, UK garage and Afro house tags in the taste quiz** (Phase 0; noticed in KRATE_SPEC §13.9). Krate's quiz tags are EDM/open-format heavy; extra tags (2-step vs 4x4, speed garage, amapiano log drums, organic vs tech Afro house) would steer research for how the owner actually plays. The brief asks for Krate's 10 questions verbatim, so this would be additive.

- **Show Essentia's own confidence** (Phase 0; noticed in BASELINE, mock-mode fidelity notes). Show key strength and BPM confidence next to a detected value, so the user can judge whether to accept it over a provider's. The clean mock clips detect exactly, but real previews are mixed music.

- **Name the DJ from settings everywhere it appears** (Phase 0; noticed in KRATE_SPEC §13.5). Exports, share pages and the crowd screen should use the configured DJ name instead of hard-coding it; Krate hard-codes "DJ KYN" in its header while its export setting is configurable.

- **Rekordbox Device Library (USB `export.pdb`) export** (Phase 0; noticed in the brief's workflow). Write straight to a USB stick for the XDJ-XZ. Out of scope: the format is undocumented and reverse-engineered; the XML import → Rekordbox → USB route covers it honestly.

- **One mock catalog for both tracks** (Phase 0; noticed in the mock-mode smoke test). In mock mode What's Next answers from the recs engine's own fixtures (`lib/recs/mock/`), so its picks don't match the shared catalog's search, covers or previews. Sharing `lib/mock/catalog.ts` (and `lib/mock/env.ts` for `isMockMode`, as `qa/RECS_HANDOFF.md` suggests) would close the gap. Recs-owned; raised on Kdog128/MixInKey#2.

- **Per-request forced failures in mock mode** (Phase 0; noticed in the `MOCK_FAIL` design). For example an `x-mock-fail` header honoured only when `MOCK_APIS=1`, so Phase 8's e2e can fail one provider per test without restarting the server with a new `MOCK_FAIL`.

- **Load `@vercel/analytics` only on Vercel** (Phase 0; noticed in BASELINE console errors). Gate it on `process.env.VERCEL`, not on every production build: `next start` locally and in CI logs a 404 and a console error on every page.

- **`getBpmCompatibility` in `lib/camelot.ts` treats any tempo ratio under 2.1 as half-time** (Phase 0; noticed in RECS_HANDOFF). Found by the recs agent (`qa/RECS_HANDOFF.md`); the engine works around it. Phase 1's `lib/camelot.ts` tests should pin the intended behaviour before anyone changes it, since Compatibility scores depend on it.

- **A "reset demo data" action in mock mode** (Phase 0; noticed in the mock DB). Or `MOCK_SEED` per visitor via a query flag, so a reviewer can get back to the seeded state without clearing localStorage or restarting with `MOCK_DB_FILE` removed.

- **Compare two sets in the review** (Phase 6a). Side by side, or "since last time at this venue": the same timelines, curves and key journey for two nights, so a residency's progress shows. Phase 13 (venues) would supply the pairing.

- **Return keyboard focus to Perform mode when its side panel closes** (Phase 6a; seen while writing the review e2e). Closing the panel (Requests, Visuals, …) leaves focus outside the popup, so Space and the arrows do nothing until you click in it. Small, but it matters in a dark booth.
