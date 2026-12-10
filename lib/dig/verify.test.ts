/**
 * Verification is bounded: a provider that never answers can't hold a
 * research step (and its run's lease) past its deadline.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installMockMode } from "@/lib/mock/install";
import { MOCK_TRACKS } from "@/lib/mock/catalog";
import type { Candidate } from "@/lib/dig/candidates";
import { verifyCandidates, type VerifyOutcome } from "@/lib/dig/verify";

const hang = vi.hoisted(() => ({ recco: false, token: false }));
const never = () => new Promise<never>(() => undefined);
vi.mock("@/lib/reccobeats", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/reccobeats")>();
  return { ...real, fetchReccoBeatsBySpotifyIds: (ids: string[]) => (hang.recco ? never() : real.fetchReccoBeatsBySpotifyIds(ids)) };
});
vi.mock("@/lib/spotify-auth", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/spotify-auth")>();
  return { ...real, getSpotifyToken: () => (hang.token ? never() : real.getSpotifyToken()) };
});

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});
beforeEach(() => {
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_FAIL", "");
  for (const level of ["log", "warn", "info"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  hang.recco = hang.token = false;
});
afterAll(() => vi.unstubAllEnvs());

const [known] = MOCK_TRACKS;
const candidate: Candidate = {
  artist: known.artists[0].name,
  title: known.title,
  mix: null,
  label: null,
  year: null,
  genre: null,
  energy: null,
  why: "",
  wildcard: false,
  sources: [],
  readings: [],
  angles: ["edits"],
};

async function verifyOne(): Promise<VerifyOutcome> {
  const outcomes: VerifyOutcome[] = [];
  await verifyCandidates([candidate], async (outcome) => void outcomes.push(outcome));
  return outcomes[0];
}

describe("verifyCandidates bounds", () => {
  it("carries on without ReccoBeats' features when ReccoBeats never answers", async () => {
    hang.recco = true;
    const outcome = await verifyOne();
    expect(outcome.ok).toBe(true);
  }, 20_000);

  it("reports Spotify unavailable when Spotify sign-in never answers", async () => {
    hang.token = true;
    expect(await verifyOne()).toMatchObject({ ok: false, reason: "Spotify unavailable" });
  }, 20_000);
});
