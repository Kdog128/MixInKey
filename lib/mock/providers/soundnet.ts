/**
 * SoundNet Track Analysis (RapidAPI) fixture:
 * `GET track-analysis.p.rapidapi.com/pktx/spotify/{spotifyId}`. Needs the
 * `x-rapidapi-key` header like the real gateway; features are 0–100 integers.
 */
import { findTrackById, hashInts, pitchClassAndMode, providerView } from "@/lib/mock/catalog";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function handle(req: MockRequest): Response {
  if (!req.headers.get("x-rapidapi-key")) {
    return json({ message: "Invalid API key. Go to https://docs.rapidapi.com/docs/keys for more info." }, 401);
  }
  const id = req.url.pathname.match(/^\/pktx\/spotify\/([^/]+)$/)?.[1];
  if (!id) return json({ message: "Endpoint does not exist" }, 404);
  const track = findTrackById(decodeURIComponent(id));
  const view = track && providerView(track, "soundnet");
  if (!track || !view) return json({ error: "Track not found" }, 404);

  const { pitch, mode } = pitchClassAndMode(view.camelot);
  const [h0, h1, h2] = hashInts(`soundnet:${track.id}`, 3);
  const seconds = Math.round(track.durationMs / 1000);
  return json({
    key: NOTE_NAMES[pitch],
    mode: mode === 1 ? "major" : "minor",
    camelot: view.camelot.label,
    tempo: view.bpm,
    duration: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    popularity: track.popularity,
    energy: Math.round(track.energy * 100),
    danceability: Math.round(track.danceability * 100),
    happiness: Math.round(track.valence * 100),
    acousticness: h0 % 8,
    instrumentalness: 30 + (h1 % 60),
    liveness: 4 + (h2 % 20),
    speechiness: 3 + (h0 % 7),
    loudness: `${-(5 + (h1 % 5))} dB`,
  });
}

export const soundnet: MockProvider = {
  name: "soundnet",
  hosts: ["track-analysis.p.rapidapi.com"],
  latencyMs: 650,
  failure: 429,
  handle,
  error: (status) =>
    json(
      status === 429
        ? { message: "You have exceeded the rate limit per second for your plan, BASIC, by the API provider" }
        : { messages: "The API is unreachable, please contact the API provider", info: "Your Client (working) ---> Gateway (working) ---> API (not working)" },
      status
    ),
};
