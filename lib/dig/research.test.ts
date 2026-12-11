import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { MAX_POOL_WILDCARDS, POOL_SIZE } from "@/lib/dig/model";
import { Job, LeaseLost } from "@/lib/dig/job";
import { isStalled, startResearch, stepRun } from "@/lib/dig/research";
import { getRun, loadDigView, poolRows, type Db } from "@/lib/dig/store";

const A = "11111111-1111-4111-8111-111111111111";
const db = createMockSupabaseClient() as unknown as Db;

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});

beforeEach(() => {
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubEnv("MOCK_SEED", "cache");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_FAIL", "");
  vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  resetMockDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

afterAll(() => vi.unstubAllEnvs());

async function gig(brief = "Rooftop day party: deep and Afro house through golden hour, then UK garage to finish.", settings: Record<string, unknown> = {}) {
  const { data, error } = await db
    .from("gigs")
    .insert({ client_id: A, name: "Rooftop", brief, brief_settings: { genres: ["Afro House", "UK Garage"], popularity: 40, ...settings } })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return String((data as { id: string }).id);
}

async function runToEnd(gigId: string, runId: string, budgetMs = 60_000) {
  for (let i = 0; i < 50; i++) {
    const state = await stepRun(db, A, runId, `worker-${i}`, { budgetMs });
    if (state === "done") return i + 1;
  }
  throw new Error("run never finished");
}

describe("a run whose gig was deleted", () => {
  it("is cancelled at its next step, before any paid search", async () => {
    const gigId = await gig();
    const started = await startResearch(db, A, gigId);
    // The gig goes after deleteGig cancelled its runs but before this one was queued: the run is left queued, unlinked.
    await db.from("gigs").delete().eq("id", gigId);
    expect(await getRun(db, A, started.run.id)).toMatchObject({ gig_id: null, status: "queued" });

    expect(await stepRun(db, A, started.run.id, "w1")).toBe("done");
    expect(await getRun(db, A, started.run.id)).toMatchObject({ status: "cancelled", stage: "Gig deleted", searches: 0 });
  });
});

describe("research run (mock mode, end to end)", () => {
  it("digs 50 verified tracks with a bench, wildcards and varied confidence", async () => {
    const gigId = await gig();
    const started = await startResearch(db, A, gigId);
    expect(started).toMatchObject({ created: true, cached: false, run: { kind: "dig", status: "queued", active: true } });
    await runToEnd(gigId, started.run.id);

    const view = await loadDigView(db, A, gigId);
    expect(view.run).toMatchObject({ status: "succeeded", stage: "Pool ready", active: false, error_code: null });
    expect(view.pool).toHaveLength(POOL_SIZE);
    expect(view.bench.length).toBeGreaterThanOrEqual(8);
    expect(view.counts.wildcards).toBeGreaterThan(0);
    expect(view.counts.wildcards).toBeLessThanOrEqual(MAX_POOL_WILDCARDS);
    expect(new Set(view.pool.map((t) => t.confidence))).toEqual(new Set(["high", "medium", "low"]));
    expect(view.pool.every((t) => t.spotify_id && (t.bpm != null || t.camelot != null))).toBe(true);
    expect(view.pool.map((t) => t.position)).toEqual([...Array(POOL_SIZE).keys()]);
    expect(view.pool.some((t) => t.energy != null && t.danceability != null)).toBe(true);
    expect(view.pool.some((t) => t.preview_provider === "deezer")).toBe(true);
    expect(view.bench[0].rank_score).not.toBeNull();
    expect(view.poll).toBe(false);

    const messages = view.run!.log.map((l) => l.message);
    expect(messages[0]).toBe("Research queued.");
    expect(messages.some((m) => /^Searching the web from 3 angles/.test(m))).toBe(true);
    expect(messages.some((m) => /^✗ .*: not on Spotify$/.test(m))).toBe(true);
    expect(messages.some((m) => /^✓ .*high confidence\. .* agrees?\./.test(m))).toBe(true);
    expect(messages.at(-1)).toMatch(/^Done: 50\/50 in the pool, \d+ on the bench, \d+ rejected\.$/);
    expect(view.run!.counts).toMatchObject({ pool: 50 });
    expect(view.run!.notes).toMatch(/Searched Beatport/);
  }, 30_000);

  it("streams: tracks land while the run is still going, and a lost worker's run resumes from its cursor", async () => {
    const gigId = await gig();
    const { run } = await startResearch(db, A, gigId);
    // A tiny budget: the first step searches, the next ones verify a chunk each.
    expect(await stepRun(db, A, run.id, "w1", { budgetMs: 1 })).toBe("continue");
    const afterSearch = await getRun(db, A, run.id);
    expect((afterSearch.candidates as unknown[]).length).toBeGreaterThan(55);
    expect(afterSearch).toMatchObject({ status: "running", searches: 3, cursor: 0 });

    expect(await stepRun(db, A, run.id, "w2", { budgetMs: 1 })).toBe("continue");
    // budget 1 ms still verifies one chunk before checking the clock
    const partial = await poolRows(db, A, gigId);
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(POOL_SIZE);
    const mid = await getRun(db, A, run.id);
    expect(mid.cursor).toBe(8);

    // A worker claims and dies without releasing: nobody else can claim until the lease expires.
    const { data } = await db.rpc("claim_research_run", { p_worker: "crashed", p_lease_seconds: 90, p_run_id: run.id });
    expect((data as unknown[]).length).toBe(1);
    expect(await stepRun(db, A, run.id, "w3")).toBe("busy");
    expect(isStalled(await getRun(db, A, run.id))).toBe(false);

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 91_000 });
    try {
      expect(isStalled(await getRun(db, A, run.id))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    await db.from("research_runs").update({ lease_expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", run.id);
    await runToEnd(gigId, run.id);
    const view = await loadDigView(db, A, gigId);
    expect(view.pool).toHaveLength(POOL_SIZE);
    expect(new Set(view.pool.map((t) => t.spotify_id)).size).toBe(POOL_SIZE);
    const final = await getRun(db, A, run.id);
    expect(final).toMatchObject({ status: "succeeded", searches: 3 });
    // Steps that made progress reset the count to 1; the crashed claim and the finishing one each add one.
    expect(Number(final.attempts)).toBe(3);
  }, 30_000);

  it("returns the active run instead of starting a second one", async () => {
    const gigId = await gig();
    const first = await startResearch(db, A, gigId);
    const second = await startResearch(db, A, gigId);
    expect(second).toMatchObject({ created: false, run: { id: first.run.id } });
  });

  it("two starts at the same moment (a double submit, two tabs) start one dig, not two", async () => {
    const gigId = await gig();
    const [first, second] = await Promise.all([startResearch(db, A, gigId), startResearch(db, A, gigId)]);
    expect(first.run.id).toBe(second.run.id);
    expect([first.created, second.created].sort()).toEqual([false, true]);
    const { data } = await db.from("research_runs").select("id").eq("gig_id", gigId);
    expect(data).toHaveLength(1);
  });

  it("brief cache: an identical brief reuses the candidates without spending (any visitor)", async () => {
    const B = "22222222-2222-4222-8222-222222222222";
    const first = await gig();
    const { run } = await startResearch(db, A, first);
    await runToEnd(first, run.id);

    const { data } = await db
      .from("gigs")
      .insert({ client_id: B, name: "Same", brief: "  rooftop DAY party: deep and afro house through golden hour, then UK garage to finish ", brief_settings: { genres: ["afro house", "uk garage"], popularity: 40 } })
      .select("id")
      .single();
    const other = String((data as { id: string }).id);
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    const cached = await startResearch(db, B, other);
    expect(cached).toMatchObject({ created: true, cached: true, run: { cached: true, stage: "Reusing research from an identical brief" } });
    for (let i = 0; i < 20; i++) if ((await stepRun(db, B, cached.run.id, `b-${i}`)) === "done") break;
    const row = await getRun(db, B, cached.run.id);
    expect(row).toMatchObject({ status: "succeeded", searches: 0, cached_from: run.id });
    expect((await loadDigView(db, B, other)).pool).toHaveLength(POOL_SIZE);
  }, 30_000);

  it("failures: no key, caps, nothing verified, all searches failing", async () => {
    const gigId = await gig("A brief nobody has written before about a very particular night");
    vi.stubEnv("PERPLEXITY_API_KEY", "");
    await expect(startResearch(db, A, gigId)).rejects.toMatchObject({ code: "no_key" });
    vi.stubEnv("PERPLEXITY_API_KEY", "mock-perplexity-key");

    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "0");
    await expect(startResearch(db, A, gigId)).rejects.toMatchObject({ code: "cap_visitor" });
    vi.stubEnv("DIG_DAILY_CAP_PER_VISITOR", "");
    vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "0");
    await expect(startResearch(db, A, gigId)).rejects.toMatchObject({ code: "cap_global" });
    vi.stubEnv("DIG_DAILY_CAP_GLOBAL", "");

    const empty = await gig("abc");
    await db.from("gigs").update({ brief: "" }).eq("id", empty);
    await expect(startResearch(db, A, empty)).rejects.toMatchObject({ code: "no_brief" });

    vi.stubEnv("MOCK_FAIL", "perplexity:503");
    const { run } = await startResearch(db, A, gigId);
    await runToEnd(gigId, run.id);
    expect(await getRun(db, A, run.id)).toMatchObject({ status: "failed", error_code: "bad_response", stage: "Research failed" });

    vi.stubEnv("MOCK_FAIL", "spotify:500");
    const again = await startResearch(db, A, gigId);
    await runToEnd(gigId, again.run.id);
    const failed = await getRun(db, A, again.run.id);
    expect(failed).toMatchObject({ status: "failed", error_code: "nothing_verified", error: "Nothing verified. Check the research log, then re-dig.", stage: "Nothing verified" });
  }, 30_000);

  it("a re-dig where nothing verifies keeps the old pool and bench", async () => {
    const gigId = await gig();
    await runToEnd(gigId, (await startResearch(db, A, gigId)).run.id);
    const before = await loadDigView(db, A, gigId);
    expect(before.pool).toHaveLength(POOL_SIZE);

    vi.stubEnv("MOCK_FAIL", "spotify:500");
    const redig = await startResearch(db, A, gigId);
    expect(redig.run.kind).toBe("redig");
    await runToEnd(gigId, redig.run.id);
    expect(await getRun(db, A, redig.run.id)).toMatchObject({ status: "failed", error_code: "nothing_verified" });

    const after = await loadDigView(db, A, gigId);
    expect(after.pool.map((t) => t.id)).toEqual(before.pool.map((t) => t.id));
    expect(after.bench.map((t) => t.id).sort()).toEqual(before.bench.map((t) => t.id).sort());
  }, 30_000);

  it("a re-dig keeps tracks locked or 🔥'd while it was searching", async () => {
    const gigId = await gig();
    await runToEnd(gigId, (await startResearch(db, A, gigId)).run.id);
    const redig = await startResearch(db, A, gigId);
    // After the re-dig was queued (its keep list is empty), the DJ locks one track and 🔥s another.
    const [locked, fired] = await poolRows(db, A, gigId);
    await db.from("gig_pool_tracks").update({ locked: true }).eq("id", String(locked.id));
    await db.from("track_reactions").insert({ client_id: A, gig_id: gigId, context: "dig", reaction: "fire", spotify_id: fired.spotify_id, title: fired.title, artist: fired.artist });
    await runToEnd(gigId, redig.run.id);

    expect(await getRun(db, A, redig.run.id)).toMatchObject({ status: "succeeded" });
    const ids = (await poolRows(db, A, gigId)).map((row) => String(row.id));
    expect(ids).toContain(String(locked.id));
    expect(ids).toContain(String(fired.id));
  }, 30_000);

  it("a slow dig that needs many steps still finishes: only steps that make no progress count as attempts", async () => {
    const gigId = await gig();
    const { run } = await startResearch(db, A, gigId);
    // A 1 ms budget: the search, then one chunk of 8 candidates per step, so well over 7 steps.
    let steps = 0;
    for (; steps < 50; steps++) if ((await stepRun(db, A, run.id, `slow-${steps}`, { budgetMs: 1 })) === "done") break;
    expect(steps).toBeGreaterThan(7);
    const final = await getRun(db, A, run.id);
    expect(final).toMatchObject({ status: "succeeded" });
    expect((await poolRows(db, A, gigId)).length).toBe(POOL_SIZE);
    expect((final.log as { message: string }[]).filter((l) => l.message === "Research started.")).toHaveLength(1);
  }, 30_000);

  it("a worker that lost its lease runs none of its queued writes", async () => {
    const job = new Job(db, { id: "run", client_id: A, gig_id: "gig", kind: "redig" }, "lapsed");
    const ran: string[] = [];
    const first = job.serial(async () => {
      throw new LeaseLost();
    });
    const second = job.serial(async () => {
      ran.push("delete or insert");
    });
    await expect(first).rejects.toBeInstanceOf(LeaseLost);
    await expect(second).rejects.toBeInstanceOf(LeaseLost);
    expect(ran).toEqual([]);
  });

  it("a provider timing out degrades the track, it doesn't stop the run", async () => {
    vi.stubEnv("MOCK_FAIL", "reccobeats:500,soundnet:503");
    const gigId = await gig();
    const { run } = await startResearch(db, A, gigId);
    await runToEnd(gigId, run.id);
    const view = await loadDigView(db, A, gigId);
    expect(view.run?.status).toBe("succeeded");
    expect(view.pool).toHaveLength(POOL_SIZE);
  }, 30_000);
});
