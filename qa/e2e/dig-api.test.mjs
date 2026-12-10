/**
 * Dig API end to end (Phase 2a), against the running app in mock mode: brief
 * a gig, start research, poll the gig the way the UI will until the pool is
 * at 50, react (🔥, 🧊 with a bench replacement), sort, and the taste quiz.
 * No browser: the Dig UI (Phase 2b) adds its own suites. `pnpm test:e2e`
 * starts the app in mock mode (MOCK_LATENCY=0, so research is instant) or
 * uses BASE_URL.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIdFor } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

function api(clientId) {
  return async (path, { method = "GET", body } = {}) => {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: { "x-client-id": clientId, ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() };
  };
}

async function pollGig(call, id, until, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = (await call(`/api/gigs/${id}`)).body;
    if (until(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.fail(`gig never reached the expected state; last run: ${JSON.stringify(last?.dig?.run?.stage)}`);
}

test("brief → research → pool of 50 → reactions → sort", async () => {
  const call = api(clientIdFor("e2e-dig:flow"));
  const status = await call("/api/dig/status");
  assert.equal(status.status, 200);
  assert.equal(status.body.ai, true);

  const created = await call("/api/gigs", {
    method: "POST",
    body: {
      name: "Rooftop golden hour",
      brief: "Rooftop day party: deep and Afro house through golden hour, then UK garage to finish.",
      brief_settings: { genres: ["Afro House", "UK Garage"], popularity: 40, energyMin: 4, energyMax: 8 },
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.gig.id;
  assert.deepEqual(created.body.gig.brief_settings.genres, ["Afro House", "UK Garage"]);

  const started = await call(`/api/gigs/${id}/research`, { method: "POST" });
  assert.equal(started.status, 201, JSON.stringify(started.body));
  assert.equal(started.body.run.kind, "dig");

  const done = await pollGig(call, id, (gig) => gig.dig?.run && !gig.dig.run.active);
  assert.equal(done.dig.run.status, "succeeded", done.dig.run.error ?? "");
  assert.equal(done.dig.pool.length, 50);
  assert.ok(done.dig.bench.length > 0);
  assert.equal(done.dig.poll, false);
  assert.match(done.dig.run.log.at(-1).message, /^Done: 50\/50 in the pool/);

  const [first, second] = done.dig.pool;
  const fire = await call(`/api/gigs/${id}/pool/${first.id}/react`, { method: "POST", body: { reaction: "fire" } });
  assert.equal(fire.status, 200);
  assert.equal(fire.body.toast.title, "Fire. Finding more like this for the bench.");
  const topBench = fire.body.dig.bench[0];
  const ice = await call(`/api/gigs/${id}/pool/${second.id}/react`, { method: "POST", body: { reaction: "ice" } });
  assert.equal(ice.body.toast.title, "Iced. Replaced and steering away from that lane.");
  assert.equal(ice.body.dig.pool.length, 50);
  assert.equal(ice.body.dig.pool[1].spotify_id, ice.body.replacement.spotify_id);
  assert.ok(topBench);

  const sorted = await call(`/api/gigs/${id}/order`, { method: "POST", body: { sort: "bpm" } });
  const bpms = sorted.body.dig.pool.map((t) => t.bpm);
  assert.deepEqual(bpms, [...bpms].sort((a, b) => a - b));
  assert.equal(sorted.body.dig.pool_ordered, true);

  // The 🔥 refill finishes in the background; the pool stays at 50.
  const settled = await pollGig(call, id, (gig) => !gig.dig.poll);
  assert.equal(settled.dig.pool.length, 50);
  assert.equal(settled.dig.counts.fire, 1);
});

test("taste quiz and learned signals", async () => {
  const call = api(clientIdFor("e2e-dig:taste"));
  const empty = await call("/api/taste");
  assert.equal(empty.body.quiz.length, 10);
  assert.equal(empty.body.complete, false);
  const answers = Object.fromEntries(empty.body.quiz.map((q) => [q.id, "b"]));
  const saved = await call("/api/taste", { method: "PUT", body: { answers } });
  assert.equal(saved.body.complete, true);
  const reset = await call("/api/taste/reset", { method: "POST" });
  assert.equal(reset.body.toast.title, "Learned signals cleared");
});
