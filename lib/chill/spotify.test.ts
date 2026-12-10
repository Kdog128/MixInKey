import { afterEach, describe, expect, it, vi } from "vitest";
import { connectSpotifyPlayback } from "@/lib/chill/spotify";

afterEach(() => vi.unstubAllGlobals());

/** A Web Playback SDK player that's ready at once, as device "dev-1". */
class FakePlayer {
  private readonly handlers = new Map<string, (payload: unknown) => void>();
  addListener(event: string, callback: (payload: unknown) => void) {
    this.handlers.set(event, callback);
    return true;
  }
  async connect() {
    queueMicrotask(() => this.handlers.get("ready")?.({ device_id: "dev-1" }));
    return true;
  }
  disconnect() {}
  async pause() {}
  async resume() {}
  async activateElement() {}
  async getCurrentState() {
    return null;
  }
}

describe("SpotifyPlayback", () => {
  it("a play overtaken while it waited for its token sends nothing, so Spotify plays the latest track", async () => {
    vi.stubGlobal("window", { Spotify: { Player: FakePlayer } });
    const played: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      played.push(JSON.parse(String(init.body)).uris[0]);
      return new Response(null, { status: 204 });
    });
    // A's token is slow; B's comes at once.
    let release: (token: string) => void = () => {};
    const tokens = [new Promise<string>((resolve) => (release = resolve))];
    const connected = await connectSpotifyPlayback(() => tokens.shift() ?? Promise.resolve("t"));
    if (!("engine" in connected)) throw new Error(connected.error);

    const track = (id: string) => ({ id, title: id, artist: "X", duration_ms: null });
    const a = connected.engine.play(track("A"));
    expect(await connected.engine.play(track("B"))).toBe("playing");
    release("t");
    expect(await a).toBe("loading");
    expect(played).toEqual(["spotify:track:B"]);
  });
});
