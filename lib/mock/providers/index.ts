/**
 * Registry of mocked external APIs. The fetch interceptor (`lib/mock/fetch.ts`)
 * routes each outgoing request by hostname to one of these; any other
 * non-loopback host fails like an unreachable network.
 *
 * Adding a provider (as Phase 2 did for Perplexity research):
 *   1. Create `lib/mock/providers/<name>.ts` exporting a `MockProvider`
 *      (`lib/mock/http.ts`): its hosts, typical latency, default forced
 *      failure, a `handle(req)` that returns the real API's documented JSON
 *      shape built from the shared catalog (`lib/mock/catalog.ts`) so providers
 *      agree, and an `error(status)` in the API's own error format.
 *   2. Add it to `MOCK_PROVIDERS` below — that's all the wiring there is:
 *      `MOCK_FAIL=<name>[:status|timeout]`, `MOCK_LATENCY` and `MOCK_LOG` apply
 *      automatically.
 *   3. If the real client reads an API key from env, add a placeholder to
 *      `PLACEHOLDER_KEYS` in `lib/mock/install.ts` so the client code path runs.
 *   4. Unit-test the parsing against the fixture (call the real client module
 *      with the interceptor installed; see `lib/mock/providers.test.ts`).
 *
 * Key exports: `MOCK_PROVIDERS`, `providerForHost`.
 */
import type { MockProvider } from "@/lib/mock/http";
import { deezer } from "@/lib/mock/providers/deezer";
import { getsongbpm } from "@/lib/mock/providers/getsongbpm";
import { itunes } from "@/lib/mock/providers/itunes";
import { lastfm } from "@/lib/mock/providers/lastfm";
import { acousticbrainz, musicbrainz } from "@/lib/mock/providers/musicbrainz";
import { perplexity } from "@/lib/mock/providers/perplexity";
import { reccobeats } from "@/lib/mock/providers/reccobeats";
import { soundnet } from "@/lib/mock/providers/soundnet";
import { spotify, spotifyAccounts } from "@/lib/mock/providers/spotify";
import { supabaseAuth } from "@/lib/mock/providers/supabase-auth";

export const MOCK_PROVIDERS: readonly MockProvider[] = [
  spotifyAccounts,
  spotify,
  itunes,
  reccobeats,
  getsongbpm,
  soundnet,
  musicbrainz,
  acousticbrainz,
  lastfm,
  deezer,
  perplexity,
  supabaseAuth,
];

const byHost = new Map(MOCK_PROVIDERS.flatMap((p) => p.hosts.map((host) => [host, p] as const)));

export function providerForHost(hostname: string): MockProvider | undefined {
  return byHost.get(hostname.toLowerCase());
}
