import { describe, expect, it } from "vitest";
import { choosePlayback } from "@/lib/chill/playback";
import { spotifyPlaybackFlag, spotifyPlaybackToken } from "@/lib/chill/spotify";

describe("choosing Chill mode's playback", () => {
  it("plays previews, quietly, without the flag", () => {
    expect(choosePlayback({ flag: false, token: "t" })).toEqual({ kind: "preview", note: null });
  });

  it("plays previews with a note when the flag is on but nobody signed in to Spotify", () => {
    expect(choosePlayback({ flag: true, token: null })).toMatchObject({ kind: "preview", note: expect.stringMatching(/Premium/) });
  });

  it("uses Spotify with the flag and a streaming token", () => {
    expect(choosePlayback({ flag: true, token: "t" })).toEqual({ kind: "spotify", token: "t" });
  });

  it("has no Spotify token until Phase 7's sign-in, and reads the flag from NEXT_PUBLIC_SPOTIFY_PLAYBACK", async () => {
    expect(await spotifyPlaybackToken()).toBeNull();
    const before = process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK;
    process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK = "1";
    expect(spotifyPlaybackFlag()).toBe(true);
    process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK = "0";
    expect(spotifyPlaybackFlag()).toBe(false);
    process.env.NEXT_PUBLIC_SPOTIFY_PLAYBACK = before;
  });
});
