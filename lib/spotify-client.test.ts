import { afterEach, describe, expect, it, vi } from "vitest";
import { disconnectSpotify, fetchSpotifyStatus } from "@/lib/spotify-client";

const connected = { enabled: true, connected: true, user: { id: "dj", name: "DJ" } };
const disconnected = { enabled: true, connected: false, user: null };

/** fetch answering DELETE with `del` and GET with `get`; counts calls. */
function server(del: Response | Error, get: object) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, init?: RequestInit) => {
      calls.push(init?.method ?? "GET");
      if (init?.method === "DELETE") {
        if (del instanceof Error) throw del;
        return del;
      }
      return Response.json(get);
    })
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("disconnectSpotify", () => {
  it("publishes the server's answer", async () => {
    server(Response.json(disconnected), connected);
    await disconnectSpotify();
    expect(await fetchSpotifyStatus()).toEqual(disconnected);
  });

  it("rejects when the server refuses or can't be reached, after refreshing the status (so no 'disconnected' toast)", async () => {
    const calls = server(new Response("oops", { status: 500 }), connected);
    await expect(disconnectSpotify()).rejects.toThrow("Spotify disconnect failed (500)");
    expect(calls).toEqual(["DELETE", "GET"]);
    expect(await fetchSpotifyStatus()).toEqual(connected);

    server(new TypeError("Failed to fetch"), connected);
    await expect(disconnectSpotify()).rejects.toThrow("Spotify disconnect failed (network)");
  });
});
