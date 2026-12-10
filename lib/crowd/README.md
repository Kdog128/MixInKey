# lib/crowd — the crowd screen's link to Perform mode

Phase 5b's dual view: Perform mode (the DJ screen) drives one or more crowd screens. The React side is `components/crowd/`; pages `/perform/crowd?link=<set key>` (same device) and `/crowd/<token>` (another device).

| Module | What it does |
| --- | --- |
| `protocol.ts` | `CrowdState` (what a crowd screen shows), the `hello` / `state` / `heartbeat` / `bye` messages, the reducers behind "connected" on both sides (`crowdLink`, `djLink`), `pollDelay` (backoff). Pure, tested. |
| `store.ts` | Server: read-only crowd tokens (`share_tokens`, scope `crowd`: mint, rotate, revoke), the DJ's published state + heartbeat on `perform_sessions.settings`, the public read through a token. |
| `screens.ts` | Server: crowd screens on other devices seen lately (in memory, never written by a token holder). |
| `realtime-config.ts` / `realtime.ts` | Supabase Realtime (configured project only, never mock mode): a "changed" nudge and presence on `crowd:<token>`; polling works without it. |
| `qr.ts` | QR codes (`uqr`) as one SVG path. |

Routes: `PUT /api/perform/sessions/[id]/crowd`, `POST/DELETE /api/perform/sessions/[id]/crowd-token`, `GET /api/perform/crowd/[token]`. 5c: the request page's QR rides `CrowdState.requestUrl` (shown in the crowd screen's corner while requests are open; `lib/requests/`).
