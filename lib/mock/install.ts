/**
 * Mock mode (`MOCK_APIS=1`): the whole app runs with no API keys, no network
 * and no Supabase project, on fixtures shaped exactly like the real APIs, so
 * the real parsing, caching and UI code runs unchanged.
 *
 * Entry point: `instrumentation.ts` calls `installMockMode()` once per Node.js
 * server process. The pieces:
 * - `lib/mock/fetch.ts` — server-side fetch interceptor; providers live in
 *   `lib/mock/providers/` (the registry there explains how to add one).
 * - `lib/mock/catalog.ts` — ~100 invented tracks every provider draws from,
 *   with deliberate gaps and disagreements. Perplexity research answers come
 *   from it too (`providers/perplexity.ts`), and the Dig worker paces
 *   verification so a mock dig streams in over about 20 s
 *   (`lib/dig/research.ts`).
 * - `lib/mock/db/` — in-memory supabase-js–compatible DB that
 *   `createSupabaseServerClient()` returns in mock mode (never the real one),
 *   seeded lazily per visitor `client_id`.
 * - `lib/mock/artwork.ts` + `app/api/mock/artwork/[id]` — SVG covers;
 *   `lib/mock/audio.ts` + `app/api/mock/audio/[clip]` — synthesized previews.
 *   Both routes 404 outside mock mode.
 * - `lib/mock/env.ts` — the switches (`MOCK_FAIL`, `MOCK_SEED`, `MOCK_DB_FILE`,
 *   `MOCK_LATENCY`, `MOCK_LOG`, `MOCK_NOW`).
 *
 * Key export: `installMockMode`.
 */
import { mockSeed } from "@/lib/mock/env";
import { installMockFetch } from "@/lib/mock/fetch";
import { MOCK_PROVIDERS } from "@/lib/mock/providers";

/**
 * Provider clients bail out early without a key, so mock mode sets stand-ins.
 * Real keys are replaced too: they would never be sent anywhere (every
 * provider host is intercepted), and this keeps them out of mock-mode logs.
 */
const PLACEHOLDER_KEYS = {
  SPOTIFY_CLIENT_ID: "mock-spotify-client-id",
  SPOTIFY_CLIENT_SECRET: "mock-spotify-client-secret",
  RAPIDAPI_KEY: "mock-rapidapi-key",
  GETSONGBPM_API_KEY: "mock-getsongbpm-key",
  LASTFM_API_KEY: "mock-lastfm-key",
  PERPLEXITY_API_KEY: "mock-perplexity-key",
};

export function installMockMode(): void {
  Object.assign(process.env, PLACEHOLDER_KEYS);
  installMockFetch();
  console.log(
    `[mock] MOCK_APIS=1: ${MOCK_PROVIDERS.length} providers mocked (${MOCK_PROVIDERS.map((p) => p.name).join(", ")}), ` +
      `in-memory DB (MOCK_SEED=${mockSeed()}), other hosts blocked` +
      (process.env.MOCK_FAIL ? `, MOCK_FAIL=${process.env.MOCK_FAIL}` : "")
  );
}
