# lib/chill — Chill mode

Phase 5c's Chill mode, for house parties and pre-games where nobody is mixing: the music plays itself, the visualizer fills the screen, rolling recommendations keep it harmonically compatible, and guests request songs from a QR code. The React side is `components/chill-mode/`; it opens from the `/perform` launcher ("Start Chill mode", `?mode=chill`).

| Module | What it does |
| --- | --- |
| `queue.ts` | The queue on Perform mode's running order (`lib/perform/state.ts`): `fitsNow` (best fits for what's playing, Phase 3's `rankFits`), `refill` (keep `ROLLING_AHEAD` = 3 compatible tracks queued, each chained from the one before; logged `queued`, source `auto`), `chillTrack`, `playedIds`. Pure, tested. |
| `candidates.ts` | Where fits come from: the gig's bench and pool, and the recs engine after now playing and the queue's tail (`POST /api/plan/candidates` → `lib/recs-client.ts`). Injectable sources, tested. |
| `playback.ts` | The `PlaybackEngine` seam and `PreviewPlayback`: each 30-second preview once, faded in and out, through the shared `AudioContext` into an analyser (the visualizer reacts to the music), `ended` drives auto-advance, the next preview fetched ahead. `choosePlayback` picks the engine. |
| `spotify.ts` | The Spotify Web Playback SDK engine behind `NEXT_PUBLIC_SPOTIFY_PLAYBACK=1` (see limits). |
| `use-chill-session.ts` | The Chill session (React): the queue kept in this browser per set, its perform log as a session with `mode: "chill"`. |

## The perform log

A Chill session is a `perform_sessions` row with `mode = 'chill'` (Phase 1's check allows it; `createSessionSchema` accepts it). Events: `session_started`, `track_started` (source `manual` for Play/Skip, `auto` when a preview ends), `off_plan` ("Play next" on a fit), `queued` (a rolling recommendation joined the end; payload `{ reason, off_plan: <bench|pool|recs> }`), `request_accepted` (a guest request slotted in at its best position), `session_ended`.

## Spotify Web Playback SDK: what's built and its limits

- **Off unless** `NEXT_PUBLIC_SPOTIFY_PLAYBACK=1` at build time. Without it, previews play and nothing mentions Spotify.
- **Needs a user token that can stream.** The SDK requires **Spotify Premium** and a user access token with the `streaming` scope handed to the browser. MixInKey has no such sign-in yet (the existing Spotify cookie session is server-only, with `user-read-recently-played playlist-read-private`); **Phase 7** builds Spotify OAuth (PKCE). Until then `spotifyPlaybackToken()` answers null, the SDK script is never loaded, and Chill mode plays previews with one quiet line saying why.
- **Never in mock mode:** there is no user token there either, so the SDK never loads and no request leaves the browser for Spotify.
- **Autoplay needs a gesture:** "Start Chill mode" is the click that unlocks audio (`resumeAudio`, the SDK's `activateElement`). After a reload Chill mode shows "Tap to start the music" (`resumeAudio` gives up waiting for a click after `RESUME_WAIT_MS`).
- **No analyser on Spotify audio:** the SDK's stream is DRM-protected, so with Spotify playing the visualizer runs on the BPM clock (tap to resync), not on the music.
- **Not verified** against a live account (no Premium credentials in the VM). The engine follows the SDK's documented API: `Spotify.Player`, the `ready` / `account_error` / `authentication_error` / `initialization_error` / `player_state_changed` events, `PUT /v1/me/player/play?device_id=…`; "ended" is the state going to paused at 0 with the track among `previous_tracks`.
- Phase 7: make `spotifyPlaybackToken()` return the signed-in user's token (with `streaming user-read-email user-read-private`), and Chill mode uses the SDK with no other change.
