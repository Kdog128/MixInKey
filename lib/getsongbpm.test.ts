import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "getsongbpm-secret-key-for-test";

/** Everything written through console while `run` loads and calls the module. */
async function logsWhile(run: (mod: typeof import("@/lib/getsongbpm")) => Promise<unknown>): Promise<string> {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
  vi.resetModules();
  await run(await import("@/lib/getsongbpm"));
  return spies.flatMap((spy) => spy.mock.calls.flat()).map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg) ?? String(arg))).join("\n");
}

describe("getsongbpm logging", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("never writes the API key to the logs, on load or on a lookup", async () => {
    vi.stubEnv("GETSONGBPM_API_KEY", KEY);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ search: [{ title: "Gypsy Woman", artist: { name: "Crystal Waters" }, tempo: "122", key_of: "A" }] })));
    vi.stubGlobal("fetch", fetchMock);
    const logs = await logsWhile((mod) => mod.fetchGetSongBpmData({ artist: "Crystal Waters", title: "Gypsy Woman" }));
    expect(fetchMock).toHaveBeenCalled();
    expect(logs).not.toContain(KEY);
  });

  it("never writes the API key to the logs when the request fails", async () => {
    vi.stubEnv("GETSONGBPM_API_KEY", KEY);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const logs = await logsWhile((mod) => mod.fetchGetSongBpmData({ artist: "Crystal Waters", title: "Gypsy Woman" }));
    expect(logs).not.toContain(KEY);
  });
});
