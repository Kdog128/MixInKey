# lib/requests — guest requests, crowd reactions, the party playlist

Phase 5c. Guests are anonymous phones with a read-only link: `/request/<token>` during a set (Perform mode or Chill mode; token scope `requests`) and `/party/<token>` before a gig (scope `collab`). Their rows are written by the server under the DJ's client_id. The React side is `components/requests/` (the DJ's queue, meter and QR) and `components/guest/` (the guest pages); the gig page's moderation is `components/party/`.

| Module | What it does |
| --- | --- |
| `model.ts` | The shared shapes: `GuestRequest`, `GuestTrack`, `GuestView` (what a guest page shows — never ids, other guests or the plan), the Zod schemas for every route, `REACTIONS`. `guestMediaUrl`: a guest-sent artwork or preview URL survives only as https on the search's media hosts (Spotify, iTunes, Deezer) or mock mode's own media, at submit and when a saved row is read. |
| `score.ts` | `scoreRequest` / `bestSlot`: 0–100 against now playing and the rest of the running order (Phase 3's `transitionCost` + a cost per track the guest waits), a verdict (fits now / fits later / tricky / no BPM-key) and the best position. Orders what guests asked for; not a recommendation engine. Pure, tested. |
| `profanity.ts` | `checkText`: a short curated list and a normalizer (case, accents, look-alike digits/symbols, separators, stretched letters), whole-word matching. Slurs are turned away everywhere (track names too); swearing only in what guests type (name, message). Pure, tested. |
| `rate-limit.ts` | `RateLimiter`: sliding windows, several per limiter, `takeAll` across limiters without spending on a refusal. Pure, tested. |
| `reactions.ts` | Tallies for 🔥 / ❄️ / 🙌: totals, the meter's shares, the room's mood. Pure, tested. |
| `tap-sender.ts` | A guest's taps on their way: batched, one batch at a time a second apart (the server's pace), and a batch turned away as too fast is resent. Pure but for timers, tested. |
| `store.ts` | Server. Owner: the request link (mint / rotate / close, on `lib/share-tokens.ts`), now playing for guests (`perform_sessions.settings.requests_now`), the queue + reaction totals, decide; the party link, its queue, approve (Phase 2's `importToPool`) / reject. Guests: view, submit (profanity → in-memory limits per guest / IP / room → dedupe → a durable per-guest count → BPM/key from the shared cache, else through the pipeline with a 6 s cap; pipeline lookups can hit paid providers, so they count on the shared daily counter per link (`GUEST_LOOKUPS_PER_LINK_DAILY`, default 40) and site-wide (`GUEST_LOOKUPS_SITE_DAILY`, default 400), and past either the request goes in without BPM/key), react (one `crowd_reaction` event per batch at now playing's position). |
| `http.ts` | Route helpers: the guest's identity from the request (IP from the proxy headers + the page's random device id, `x-guest-device`), hashed by `store.ts` with `GUEST_FINGERPRINT_SALT` — never a raw IP; `withGuestDb` answers a `GuestError` with its status (`Retry-After` on 429). |
| `device.ts` | `guestDevice`: the guest phone's random device id (`x-guest-device`), kept in localStorage, else random per page — never one id every storage-blocked phone shares. Client. |

Routes: `GET/POST /api/guest/[token]`, `POST /api/guest/[token]/react` (public); `GET/POST/DELETE/PUT /api/perform/sessions/[id]/requests`, `PATCH …/requests/[requestId]`, `GET/POST/DELETE /api/gigs/[id]/party`, `POST …/party/[requestId]` (owner). No migration: Phase 1's `guest_requests` and `share_tokens` carry it; a missing table answers 503 `needs_migration`.

Limits worth knowing: the in-memory limits are per server instance (the durable per-guest count on `guest_requests` holds across instances); the room's taps on the DJ's meter are polled every 3 s.
