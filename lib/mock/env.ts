/**
 * Mock-mode switches, read from the environment on every call so tests and
 * `instrumentation.ts` see the same values. Safe to import from any server module.
 *
 * - `MOCK_APIS=1`            turn mock mode on (fixtures + in-memory DB).
 * - `MOCK_FAIL=a,b:429,all`  force provider failures (see `mockFailureFor`).
 * - `MOCK_SEED=demo|cache|0` what the in-memory DB starts with (default `demo`).
 * - `MOCK_DB_FILE=path`      persist the in-memory DB as JSON between restarts.
 * - `MOCK_LATENCY=1`         multiplier for simulated provider latency (0 = instant).
 * - `MOCK_LOG=1`             log every intercepted request.
 * - `MOCK_NOW=<ISO time>`    anchor for seeded timestamps (reproducible captures).
 * - `MOCK_RETRY_AFTER=<s>`   `Retry-After` on forced 429s that don't set their own (default 1).
 */

export type MockFailureMode = "timeout" | number;

export function isMockMode(): boolean {
  return process.env.MOCK_APIS === "1";
}

/**
 * Forced failure for a provider, or null. `MOCK_FAIL` is a comma list of
 * `provider[:mode]` where mode is an HTTP status (`429`, `500`, `503`…) or
 * `timeout`; `all` matches every provider. Without a mode the provider's own
 * default applies (`defaultMode`).
 */
export function mockFailureFor(
  provider: string,
  defaultMode: MockFailureMode
): MockFailureMode | null {
  const spec = process.env.MOCK_FAIL?.trim();
  if (!spec) return null;

  for (const entry of spec.split(",")) {
    const [name, mode] = entry.trim().toLowerCase().split(":");
    if (name !== provider && name !== "all") continue;
    if (!mode) return defaultMode;
    if (mode === "timeout") return "timeout";
    const status = Number.parseInt(mode, 10);
    return Number.isInteger(status) && status >= 400 && status <= 599 ? status : defaultMode;
  }
  return null;
}

export type MockSeed = "demo" | "cache" | "none";

export function mockSeed(): MockSeed {
  const value = process.env.MOCK_SEED?.trim().toLowerCase();
  if (value === "0" || value === "none" || value === "false") return "none";
  if (value === "cache") return "cache";
  return "demo";
}

export function mockLatencyFactor(): number {
  const value = Number.parseFloat(process.env.MOCK_LATENCY ?? "");
  return Number.isFinite(value) && value >= 0 ? value : 1;
}

export function mockLogEnabled(): boolean {
  return process.env.MOCK_LOG === "1";
}

/** Epoch ms that seeded rows are dated relative to: `MOCK_NOW`, else the real clock. */
export function mockNow(): number {
  const anchor = Date.parse(process.env.MOCK_NOW ?? "");
  return Number.isFinite(anchor) ? anchor : Date.now();
}

/** `Retry-After` (seconds, as sent) for a forced 429 whose provider doesn't set one. */
export function mockRetryAfter(): string {
  const value = Number.parseFloat(process.env.MOCK_RETRY_AFTER ?? "");
  return Number.isFinite(value) && value >= 0 ? String(value) : "1";
}
