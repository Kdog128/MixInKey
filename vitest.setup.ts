/**
 * Runs before every Vitest file: server-memory state that outlives a request
 * — the providers' cooldown circuits (`lib/http/backoff.ts`), the search
 * cache (`lib/spotify-search.ts`) and the route rate limits
 * (`lib/rate-limit.ts`) — is cleared after each test, so a forced 429 or a
 * burst of route calls in one test can't leak into the next.
 */
import { afterEach } from "vitest";
import { resetCooldowns } from "@/lib/http/backoff";
import { resetRouteLimits } from "@/lib/rate-limit";
import { resetSearchCache } from "@/lib/spotify-search";

afterEach(() => {
  resetCooldowns();
  resetSearchCache();
  resetRouteLimits();
});
