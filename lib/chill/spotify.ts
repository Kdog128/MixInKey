/**
 * Chill mode on Spotify (browser only, behind `NEXT_PUBLIC_SPOTIFY_PLAYBACK=1`):
 * the Spotify Web Playback SDK as a `PlaybackEngine` (`lib/chill/playback.ts`),
 * playing whole tracks in this tab as a Spotify Connect device.
 *
 * - `spotifyPlaybackFlag()` — the build-time flag.
 * - `spotifyPlaybackToken()` — a user access token that may stream. The SDK
 *   needs Spotify Premium and a user token with the `streaming` scope
 *   handed to the browser; MixInKey's Spotify sign-in (Phase 7: PKCE, the
 *   playback scopes) doesn't exist yet, so this answers null today and Chill
 *   mode plays previews with a note. Phase 7 replaces this one function.
 * - `connectSpotifyPlayback(getToken)` — loads the SDK script (only then:
 *   flag on and a token in hand), connects a player and resolves once it is
 *   ready, or to null with the reason (no Premium, auth failed, browser not
 *   supported). Tracks play through the Web API (`PUT /v1/me/player/play` on
 *   this device); `ended` is the SDK's state going to paused at 0 with the
 *   track among `previous_tracks`.
 *
 * Not verified against a live Spotify account (no Premium credentials in
 * the VM); built to the SDK's documented API. The SDK's audio is
 * DRM-protected, so `analyser` is null: the visualizer runs on the BPM clock.
 *
 * Key exports: `spotifyPlaybackFlag`, `spotifyPlaybackToken`,
 * `connectSpotifyPlayback`, `SPOTIFY_SDK_URL`.
 */
import type { PlaybackEngine, PlaybackStatus, PlaybackTrack } from "@/lib/chill/playback";

export const SPOTIFY_SDK_URL = "https://sdk.scdn.co/spotify-player.js";

/** The slice of the SDK's `Spotify.Player` this uses. */
interface SdkState {
  paused: boolean;
  position: number;
  duration: number;
  track_window: { current_track: { id: string } | null; previous_tracks: { id: string }[] };
}
interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  activateElement(): Promise<void>;
  getCurrentState(): Promise<SdkState | null>;
  addListener(event: string, callback: (payload: never) => void): boolean;
}
type SdkWindow = Window & {
  Spotify?: { Player: new (options: { name: string; getOAuthToken: (cb: (token: string) => void) => void; volume?: number }) => SdkPlayer };
  onSpotifyWebPlaybackSDKReady?: () => void;
};

export const spotifyPlaybackFlag = () => process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK === "1";

/** A user token with the `streaming` scope, or null. Null until Phase 7's Spotify sign-in exists. */
export async function spotifyPlaybackToken(): Promise<string | null> {
  return null;
}

let sdk: Promise<boolean> | null = null;

function loadSdk(): Promise<boolean> {
  const w = window as SdkWindow;
  if (w.Spotify) return Promise.resolve(true);
  sdk ??= new Promise<boolean>((resolve) => {
    w.onSpotifyWebPlaybackSDKReady = () => resolve(true);
    const script = document.createElement("script");
    script.src = SPOTIFY_SDK_URL;
    script.async = true;
    script.onerror = () => {
      sdk = null;
      resolve(false);
    };
    document.head.append(script);
  });
  return sdk;
}

class SpotifyPlayback implements PlaybackEngine {
  readonly kind = "spotify" as const;
  readonly analyser = null;
  private readonly listeners = new Set<() => void>();
  private state: SdkState | null = null;
  private stateAt = 0;
  private current: string | null = null;
  /** Bumped by every play and by destroy: a play overtaken while it awaited sends nothing. */
  private playId = 0;

  constructor(
    private readonly player: SdkPlayer,
    private readonly deviceId: string,
    private readonly getToken: () => Promise<string | null>
  ) {
    player.addListener("player_state_changed", ((state: SdkState | null) => {
      const before = this.state;
      this.state = state;
      this.stateAt = performance.now();
      const done = state?.paused && state.position === 0 && !before?.paused && state.track_window.previous_tracks.some((t) => t.id === this.current);
      if (done) this.listeners.forEach((listener) => listener());
    }) as (payload: never) => void);
  }

  async play(track: PlaybackTrack): Promise<PlaybackStatus> {
    const id = ++this.playId;
    this.current = track.id;
    const token = await this.getToken();
    if (id !== this.playId) return "loading";
    if (!token) return "unavailable";
    await this.player.activateElement().catch(() => undefined);
    if (id !== this.playId) return "loading";
    const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.deviceId)}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ uris: [`spotify:track:${track.id}`] }),
    }).catch(() => null);
    return res?.ok ? "playing" : "unavailable";
  }

  prefetch() {}

  pause() {
    void this.player.pause();
  }

  async resume(): Promise<PlaybackStatus> {
    await this.player.resume().catch(() => undefined);
    return "playing";
  }

  position() {
    const s = this.state;
    if (!s) return { atMs: 0, durationMs: 0 };
    return { atMs: s.paused ? s.position : Math.min(s.duration, s.position + performance.now() - this.stateAt), durationMs: s.duration };
  }

  onEnded(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  destroy() {
    this.playId++;
    this.listeners.clear();
    this.player.disconnect();
  }
}

/** A connected Spotify player in this tab, or why there isn't one. */
export async function connectSpotifyPlayback(getToken: () => Promise<string | null>): Promise<{ engine: PlaybackEngine } | { error: string }> {
  if (!(await loadSdk())) return { error: "The Spotify player didn’t load." };
  const { Spotify } = window as SdkWindow;
  if (!Spotify) return { error: "The Spotify player didn’t load." };
  const player = new Spotify.Player({ name: "MixInKey Chill mode", volume: 0.8, getOAuthToken: (cb) => void getToken().then((token) => token && cb(token)) });
  return new Promise((resolve) => {
    const fail = (error: string) => () => {
      player.disconnect();
      resolve({ error });
    };
    player.addListener("ready", (({ device_id }: { device_id: string }) => resolve({ engine: new SpotifyPlayback(player, device_id, getToken) })) as (payload: never) => void);
    player.addListener("account_error", fail("Spotify playback needs Spotify Premium."));
    player.addListener("authentication_error", fail("Spotify didn’t accept the sign-in."));
    player.addListener("initialization_error", fail("This browser can’t run the Spotify player."));
    void player.connect().then((ok) => !ok && fail("Couldn’t connect the Spotify player.")());
  });
}
