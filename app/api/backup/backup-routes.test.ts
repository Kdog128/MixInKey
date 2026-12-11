import { NextRequest } from "next/server";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as download } from "@/app/api/backup/route";
import { POST as restore } from "@/app/api/backup/import/route";
import { DELETE as revokeToken, GET as readToken, POST as makeToken } from "@/app/api/backup/token/route";
import { GET as pull } from "@/app/api/backup/pull/[token]/route";
import { BACKUP_ENCODING_HEADER } from "@/lib/backup/http";
import { BACKUP_APP, BACKUP_TABLES, BACKUP_VERSION, emptyBackupData, type Backup } from "@/lib/backup/format";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { liveShareToken } from "@/lib/share-tokens";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function request(path: string, { clientId, method = "GET", body, headers }: { clientId?: string; method?: string; body?: BodyInit; headers?: Record<string, string> } = {}) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(clientId && { "x-client-id": clientId }), "content-type": "application/json", ...headers },
    ...(body !== undefined && { body }),
  });
}

async function exportOf(clientId: string): Promise<Backup> {
  const res = await download(request("/api/backup", { clientId }));
  expect(res.status).toBe(200);
  return res.json();
}

async function restoreInto(clientId: string, backup: unknown, mode: "merge" | "replace") {
  const res = await restore(request("/api/backup/import", { clientId, method: "POST", body: JSON.stringify({ mode, backup }) }));
  return { status: res.status, body: await res.json() };
}

const added = (body: { tables: Record<string, { added: number }> }) => Object.values(body.tables).reduce((sum, t) => sum + t.added, 0);
const empty = (): Backup => ({ app: BACKUP_APP, version: BACKUP_VERSION, exported_at: "2026-12-09T21:30:00.000Z", data: emptyBackupData() });
/** A taste profile for the visitor (the demo seed has none): quiz answers, learned signals with the sets feed, export settings. */
async function withTaste(clientId: string) {
  const learned = { artists: { "kettama": 2 }, styles: { "uk garage": 1 }, notes: ["🔥 More like Kettama — Yosemite"], sets: { set_count: 2, artists: { "kettama": 1 }, lines: ["Your 5-star sets peak later."], updated_at: "2026-12-09T21:00:00.000Z" } };
  const { error } = await createMockSupabaseClient()
    .from("taste_profiles")
    .upsert({ client_id: clientId, answers: { q1: "b", q2: "b" }, learned, export_settings: { dj_name: "KYN" }, quiz_completed_at: "2026-12-01T20:00:00.000Z" }, { onConflict: "client_id" });
  expect(error).toBeNull();
}

const pullWith = (token: string, ip = "203.0.113.7") => pull(request(`/api/backup/pull/${token}`, { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ token }) });

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_NOW", "2026-12-09T21:30:00.000Z");
  resetMockDb();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

describe("/api/backup (MOCK_APIS=1)", () => {
  it("downloads every table of the visitor's data as a dated file, without client ids", async () => {
    await withTaste(A);
    const res = await download(request("/api/backup", { clientId: A }));
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="mixinkey-backup-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const backup = (await res.json()) as Backup;
    expect(backup).toMatchObject({ app: "mixinkey", version: 1 });
    expect(Object.keys(backup.data)).toEqual([...BACKUP_TABLES]);
    for (const table of ["gigs", "setlists", "setlist_tracks", "favorites", "comparison_history", "gig_pool_tracks", "gig_bench_tracks", "track_reactions", "taste_profiles", "perform_sessions", "perform_events"] as const) {
      expect(backup.data[table].length, table).toBeGreaterThan(0);
    }
    expect(JSON.stringify(backup)).not.toContain(A);
    expect(backup.data.gigs.some((gig) => gig.review_rating === 5 && typeof gig.review_notes === "string")).toBe(true);
    expect((await download(request("/api/backup"))).status).toBe(400);
  });

  it("round trip: export → wipe → restore (merge, then replace) gives back the same data", async () => {
    await withTaste(A);
    const before = await exportOf(A);
    const wiped = await restoreInto(A, empty(), "replace");
    expect(wiped.status).toBe(200);
    expect(Object.values((await exportOf(A)).data).flat()).toEqual([]);

    const merged = await restoreInto(A, before, "merge");
    expect(merged.status).toBe(200);
    expect(added(merged.body)).toBe(Object.values(before.data).flat().length);
    const back = await exportOf(A);
    expect(back.data).toEqual(before.data);
    expect(back.data.taste_profiles[0]).toMatchObject({ answers: { q1: "b", q2: "b" }, learned: { sets: { set_count: 2 } }, export_settings: { dj_name: "KYN" } });

    const replaced = await restoreInto(A, before, "replace");
    expect(replaced.body.tables.gigs).toEqual({ added: before.data.gigs.length, skipped: 0 });
    expect((await exportOf(A)).data).toEqual(before.data);
  });

  it("restoring the same file twice changes nothing the second time", async () => {
    const file = await exportOf(A);
    await restoreInto(B, file, "merge");
    const once = await exportOf(B);
    const again = await restoreInto(B, file, "merge");
    expect(added(again.body)).toBe(0);
    expect((await exportOf(B)).data).toEqual(once.data);
    await restoreInto(B, file, "replace");
    const replaced = await exportOf(B);
    await restoreInto(B, file, "replace");
    expect((await exportOf(B)).data).toEqual(replaced.data);
  });

  it("never writes into another visitor's rows: their ids get new ones under the caller", async () => {
    const fileA = await exportOf(A);
    const bBefore = await exportOf(B);
    const result = await restoreInto(B, fileA, "merge");
    expect(result.body.tables.gigs.added).toBe(fileA.data.gigs.length);

    expect((await exportOf(A)).data).toEqual(fileA.data);
    const bAfter = await exportOf(B);
    expect(bAfter.data.gigs).toHaveLength(bBefore.data.gigs.length + fileA.data.gigs.length);
    const aIds = new Set(Object.values(fileA.data).flat().map((row) => row.id).filter(Boolean));
    const fromA = bAfter.data.gigs.filter((gig) => !bBefore.data.gigs.some((mine) => mine.id === gig.id));
    expect(fromA.every((gig) => !aIds.has(gig.id))).toBe(true);
    // The restored sessions point at B's copies of the gigs, not at A's.
    const bGigIds = new Set(bAfter.data.gigs.map((gig) => gig.id));
    expect(bAfter.data.perform_sessions.every((s) => s.gig_id == null || bGigIds.has(s.gig_id))).toBe(true);
  });

  it("takes a gzipped upload and rejects files that aren't backups", async () => {
    const file = await exportOf(A);
    const zipped = gzipSync(JSON.stringify({ mode: "merge", backup: file }));
    const res = await restore(request("/api/backup/import", { clientId: B, method: "POST", body: zipped, headers: { [BACKUP_ENCODING_HEADER]: "gzip" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).tables.gigs.added).toBe(file.data.gigs.length);

    expect(await restoreInto(B, { app: "krate" }, "merge")).toEqual({ status: 400, body: { error: "This file isn't a MixInKey backup." } });
    const bad = await restore(request("/api/backup/import", { clientId: B, method: "POST", body: "not json" }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("The backup isn't valid JSON.");
  });
});

describe("backup links", () => {
  it("pull the owner's backup only, until rotated or turned off", async () => {
    expect(await (await readToken(request("/api/backup/token", { clientId: A }))).json()).toEqual({ token: null });
    const { token } = await (await makeToken(request("/api/backup/token", { clientId: A, method: "POST", body: "{}" }))).json();
    expect(await (await readToken(request("/api/backup/token", { clientId: A }))).json()).toEqual({ token });
    expect(await (await readToken(request("/api/backup/token", { clientId: B }))).json()).toEqual({ token: null });

    const res = await pullWith(token);
    expect(res.status).toBe(200);
    const pulled = (await res.json()) as Backup;
    expect(pulled.data).toEqual((await exportOf(A)).data);
    expect(pulled.data.gigs.map((g) => g.id)).not.toEqual((await exportOf(B)).data.gigs.map((g) => g.id));

    const { token: rotated } = await (await makeToken(request("/api/backup/token", { clientId: A, method: "POST", body: JSON.stringify({ rotate: true }) }))).json();
    expect(rotated).not.toBe(token);
    const old = await pullWith(token);
    expect(old.status).toBe(404);
    expect((await old.json()).error).toMatch(/turned off or replaced/);
    expect((await pullWith(rotated)).status).toBe(200);

    await revokeToken(request("/api/backup/token", { clientId: A, method: "DELETE" }));
    expect((await pullWith(rotated)).status).toBe(404);
  });

  it("other share tokens can't pull a backup", async () => {
    const db = createMockSupabaseClient();
    const gig = (await exportOf(A)).data.gigs[0].id as string;
    const fail = (error: { message: string }) => {
      throw new Error(error.message);
    };
    const pool = await liveShareToken(db, A, { gig_id: gig }, "pool", fail);
    const tracklist = await liveShareToken(db, A, { gig_id: gig }, "tracklist", fail);
    expect((await pullWith(pool, "198.51.100.1")).status).toBe(404);
    expect((await pullWith(tracklist, "198.51.100.1")).status).toBe(404);
    expect((await pullWith("short", "198.51.100.1")).status).toBe(404);
  });

  it("are rate-limited per link (429 with Retry-After)", async () => {
    const { token } = await (await makeToken(request("/api/backup/token", { clientId: A, method: "POST", body: "{}" }))).json();
    for (let i = 0; i < 12; i++) expect((await pullWith(token, `192.0.2.${i}`)).status).toBe(200);
    const limited = await pullWith(token, "192.0.2.99");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("are rate-limited per IP, even for made-up tokens", async () => {
    const ip = "192.0.2.200";
    for (let i = 0; i < 30; i++) expect((await pullWith(`made-up-token-${String(i).padStart(12, "0")}`, ip)).status).toBe(404);
    expect((await pullWith("made-up-token-xxxxxxxxxxxx", ip)).status).toBe(429);
  });
});
