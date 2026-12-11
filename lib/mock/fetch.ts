/**
 * Server-side fetch interceptor for mock mode. `installMockFetch()` wraps
 * `globalThis.fetch` once per process: a request to a registered provider host
 * (`lib/mock/providers/index.ts`) gets that provider's fixture after simulated
 * latency, or a forced failure per `MOCK_FAIL` (a forced 429 carries a
 * `Retry-After` — the provider's own, else `MOCK_RETRY_AFTER` seconds,
 * default 1 — so the backoff in `lib/http/backoff.ts` runs as it would
 * against the real API); loopback and non-HTTP URLs
 * pass through untouched; any other host is refused like an unreachable
 * network and logged, so mock mode never touches the internet.
 *
 * Used by `lib/mock/install.ts` (from `instrumentation.ts`) and the provider
 * tests. Key exports: `installMockFetch`, `createMockFetch`.
 */
import { mockFailureFor, mockLatencyFactor, mockLogEnabled, mockRetryAfter } from "@/lib/mock/env";
import { providerForHost } from "@/lib/mock/providers";

type Fetch = typeof globalThis.fetch;

const INSTALLED = Symbol.for("mixinkey.mockFetch");
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);
/** How long a forced `timeout` hangs when the caller set no AbortSignal (undici's connect timeout). */
const HANG_MS = 10_000;
const SECRET_PARAMS = /^(api_key|apikey|key|token|access_token|client_secret)$/i;

function parseUrl(input: RequestInfo | URL): URL | null {
  try {
    return new URL(input instanceof Request ? input.url : String(input));
  } catch {
    return null;
  }
}

/** URL for logs, with credential-looking query params masked. */
function redact(url: URL): string {
  const safe = new URL(url);
  for (const name of [...safe.searchParams.keys()]) {
    if (SECRET_PARAMS.test(name)) safe.searchParams.set(name, "•••");
  }
  return `${safe.host}${safe.pathname}${safe.search}`;
}

function wait(ms: number, signal: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** What undici throws when a connection can't be made. */
function networkError(reason: string): TypeError {
  return new TypeError("fetch failed", { cause: new Error(reason) });
}

export function createMockFetch(realFetch: Fetch): Fetch {
  const mockFetch: Fetch = async (input, init) => {
    const url = parseUrl(input);
    if (!url || !/^https?:$/.test(url.protocol) || LOOPBACK.has(url.hostname)) return realFetch(input, init);

    const request = new Request(input, init);
    const provider = providerForHost(url.hostname);
    if (!provider) {
      console.error(`[mock] Blocked ${request.method} ${url.host}${url.pathname}: no mock provider for this host (MOCK_APIS=1 never uses the network)`);
      throw networkError(`getaddrinfo ENOTFOUND ${url.hostname} (blocked by mock mode)`);
    }

    const started = Date.now();
    const log = (outcome: string) => {
      if (mockLogEnabled()) console.log(`[mock] ${provider.name} ${request.method} ${redact(url)} → ${outcome} (${Date.now() - started} ms)`);
    };

    await wait(provider.latencyMs * mockLatencyFactor(), request.signal);
    const failure = mockFailureFor(provider.name, provider.failure);
    if (failure === "timeout") {
      log("forced timeout");
      await wait(HANG_MS, request.signal);
      throw networkError("Connect Timeout Error (MOCK_FAIL)");
    }

    const response =
      failure != null
        ? provider.error(failure)
        : await provider.handle({
            url,
            method: request.method,
            headers: request.headers,
            body: request.method === "GET" || request.method === "HEAD" ? null : await request.text(),
          });
    if (failure === 429 && !response.headers.has("retry-after")) response.headers.set("retry-after", mockRetryAfter());
    Object.defineProperty(response, "url", { value: url.href });
    log(`${response.status}${failure != null ? " (forced)" : ""}`);
    return response;
  };
  // Keep markers other wrappers hang on fetch (e.g. Next's `_nextOriginalFetch`).
  return Object.assign(mockFetch, realFetch, { [INSTALLED]: true });
}

const isMockFetch = (fn: unknown) => typeof fn === "function" && INSTALLED in fn;

/**
 * Makes `globalThis.fetch` an accessor that wraps whatever is assigned to it,
 * so the interceptor survives code that swaps fetch out — notably `next dev`,
 * which restores its startup fetch after every server-side hot reload, and
 * Next's own fetch patching. Idempotent.
 */
export function installMockFetch(): void {
  if (isMockFetch(globalThis.fetch)) return;
  let current = createMockFetch(globalThis.fetch);
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    enumerable: true,
    get: () => current,
    set: (next: Fetch) => {
      current = isMockFetch(next) ? next : createMockFetch(next);
    },
  });
}
