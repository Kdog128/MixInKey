import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedPoolRow, SharedTracklistRow } from "@/lib/review/share";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { flushMockDb, mockDb, resetMockDb } from "@/lib/mock/db/store";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const db = createMockSupabaseClient();

beforeEach(() => {
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

/** A successful result's data (fails the test on error). */
function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  expect(result.error).toBeNull();
  return result.data as NonNullable<T>;
}

function cacheRow(spotify_id: string, extra: Record<string, unknown> = {}) {
  return {
    spotify_id,
    artist: "Artist",
    title: "Title",
    bpm: 124,
    musical_key: "Am",
    camelot_label: "8A",
    ...extra,
  };
}

describe("insert + select", () => {
  it("applies defaults, keeps explicit nulls and returns rows only with .select()", async () => {
    const plain = await db.from("favorites").insert({ client_id: A, spotify_id: "t1" });
    expect(plain).toMatchObject({ data: null, error: null, status: 201, statusText: "Created" });

    const data = ok(await db.from("favorites").select("*").eq("client_id", A).single());
    expect(data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Date.parse(data.saved_at)).not.toBeNaN();
    expect(data.name).toBeNull();

    await db.from("tracks_cache").insert([cacheRow("a"), cacheRow("b", { genres: null })]);
    const { data: rows } = await db.from("tracks_cache").select("spotify_id, genres").order("spotify_id");
    expect(rows).toEqual([
      { spotify_id: "a", genres: [] },
      { spotify_id: "b", genres: null },
    ]);
  });

  it("returns deep copies, never live rows", async () => {
    await db.from("bridge_cache").insert({ cache_key: "k", result: { path: [{ id: 1 }], message: "m" } });
    const data = ok(await db.from("bridge_cache").select("result").eq("cache_key", "k").single());
    data.result.path.push({ id: 2 });
    const again = ok(await db.from("bridge_cache").select("result").eq("cache_key", "k").single());
    expect(again.result.path).toHaveLength(1);
  });
});

describe("app call chains", () => {
  it("favorites GET/PUT: scoped delete + insert, newest first, unique per client", async () => {
    await db.from("favorites").insert([
      { client_id: A, spotify_id: "old", saved_at: "2026-12-01T10:00:00.000Z" },
      { client_id: A, spotify_id: "new", saved_at: "2026-12-08T10:00:00.000Z" },
      { client_id: B, spotify_id: "other" },
    ]);
    const data = ok(
      await db
        .from("favorites")
        .select("spotify_id, name, artist, bpm, musical_key, camelot, image, saved_at")
        .eq("client_id", A)
        .order("saved_at", { ascending: false })
    );
    expect(data.map((r: { spotify_id: string }) => r.spotify_id)).toEqual(["new", "old"]);

    const deleted = await db.from("favorites").delete().eq("client_id", A);
    expect(deleted).toMatchObject({ data: null, error: null, status: 204 });

    const dup = await db.from("favorites").insert([
      { client_id: A, spotify_id: "x" },
      { client_id: A, spotify_id: "x" },
    ]);
    expect(dup.error).toMatchObject({
      code: "23505",
      message: 'duplicate key value violates unique constraint "favorites_client_id_spotify_id_key"',
    });
    expect(dup.status).toBe(409);
    const { data: left } = await db.from("favorites").select("spotify_id, client_id");
    expect(left).toEqual([{ spotify_id: "other", client_id: B }]);
  });

  it("history POST: recent-row lookup then dedupe update scoped by id + client", async () => {
    await db.from("comparison_history").insert([
      { track1_spotify_id: "a", track2_spotify_id: "b", score: 70, client_id: A },
      { track1_spotify_id: "c", track2_spotify_id: "d", score: 50, client_id: B },
    ]);
    const recent = ok(
      await db
        .from("comparison_history")
        .select("id, track1_spotify_id, track2_spotify_id, compared_at")
        .eq("client_id", A)
        .order("compared_at", { ascending: false })
        .limit(40)
    );
    expect(recent).toHaveLength(1);

    const update = await db
      .from("comparison_history")
      .update({ score: 91, compared_at: new Date().toISOString() })
      .eq("id", recent[0].id)
      .eq("client_id", A);
    expect(update).toMatchObject({ error: null, status: 204 });
    const wrongClient = await db
      .from("comparison_history")
      .update({ score: 1 })
      .eq("id", recent[0].id)
      .eq("client_id", B)
      .select();
    expect(wrongClient.data).toEqual([]);
    const data = ok(await db.from("comparison_history").select("score").eq("client_id", A).single());
    expect(data.score).toBe(91);
  });

  it("setlists POST + GET with setlist_tracks(count)", async () => {
    const setlist = ok(
      await db
        .from("setlists")
        .insert({ name: "Warm-up", created_at: "2026-12-08T20:00:00.000Z", client_id: A })
        .select("id")
        .single()
    );
    expect(Object.keys(setlist)).toEqual(["id"]);
    await db
      .from("setlist_tracks")
      .insert(
        ["a", "b", "c"].map((spotify_id, position) => ({ setlist_id: setlist.id, spotify_id, position }))
      );
    await db.from("setlists").insert({ name: "Empty", created_at: "2026-12-09T20:00:00.000Z", client_id: A });

    const data = ok(
      await db
        .from("setlists")
        .select("id, name, created_at, setlist_tracks(count)")
        .eq("client_id", A)
        .order("created_at", { ascending: false })
    );
    expect(data.map((r: { name: string; setlist_tracks: unknown }) => [r.name, r.setlist_tracks])).toEqual([
      ["Empty", [{ count: 0 }]],
      ["Warm-up", [{ count: 3 }]],
    ]);

    const embedded = ok(
      await db
        .from("setlists")
        .select("name, tracks:setlist_tracks(spotify_id, position)")
        .eq("id", setlist.id)
        .single()
    );
    expect(embedded.tracks).toHaveLength(3);
    const { data: parent } = await db
      .from("setlist_tracks")
      .select("position, setlists(name)")
      .eq("spotify_id", "b")
      .single();
    expect(parent).toEqual({ position: 1, setlists: { name: "Warm-up" } });
  });

  it("setlists/[id] GET/PUT/DELETE: maybeSingle, replace tracks, delete with .select(), cascade", async () => {
    const setlist = ok(await db.from("setlists").insert({ name: "Set", client_id: A }).select("id").single());
    await db.from("setlist_tracks").insert([
      { setlist_id: setlist.id, spotify_id: "x", position: 1 },
      { setlist_id: setlist.id, spotify_id: "y", position: 0 },
    ]);

    const found = await db
      .from("setlists")
      .select("id, name, created_at")
      .eq("id", setlist.id)
      .eq("client_id", A)
      .maybeSingle();
    expect(ok(found).name).toBe("Set");
    const missing = await db
      .from("setlists")
      .select("id")
      .eq("id", setlist.id)
      .eq("client_id", B)
      .maybeSingle();
    expect(missing).toMatchObject({ data: null, error: null });

    const { data: ordered } = await db
      .from("setlist_tracks")
      .select("spotify_id, position")
      .eq("setlist_id", setlist.id)
      .order("position", { ascending: true });
    expect(ordered).toEqual([
      { spotify_id: "y", position: 0 },
      { spotify_id: "x", position: 1 },
    ]);

    await db.from("setlists").update({ name: "Renamed" }).eq("id", setlist.id).eq("client_id", A);
    const tracksDeleted = await db.from("setlist_tracks").delete().eq("setlist_id", setlist.id).select("id");
    expect(tracksDeleted.data).toHaveLength(2);
    await db.from("setlist_tracks").insert({ setlist_id: setlist.id, spotify_id: "z", position: 0 });

    const removed = await db
      .from("setlists")
      .delete()
      .eq("id", setlist.id)
      .eq("client_id", A)
      .select("id, name");
    expect(removed.data).toEqual([{ id: setlist.id, name: "Renamed" }]);
    expect(mockDb().tables.setlist_tracks).toHaveLength(0);
  });

  it("tracks-cache: maybeSingle, in(), guarded miss update, 23505 insert, upsert onConflict", async () => {
    await db
      .from("tracks_cache")
      .insert([cacheRow("hit"), cacheRow("miss", { bpm: null, musical_key: null })]);

    const one = await db.from("tracks_cache").select("spotify_id, bpm").eq("spotify_id", "hit").maybeSingle();
    expect(one.data).toEqual({ spotify_id: "hit", bpm: 124 });
    const batch = await db
      .from("tracks_cache")
      .select("spotify_id")
      .in("spotify_id", ["hit", "miss", "nope"]);
    expect(batch.data).toHaveLength(2);

    const guarded = await db
      .from("tracks_cache")
      .update({ genres: ["house"] })
      .eq("spotify_id", "hit")
      .is("bpm", null)
      .select("spotify_id");
    expect(guarded.data).toEqual([]);
    const missUpdate = await db
      .from("tracks_cache")
      .update({ genres: ["house"] })
      .eq("spotify_id", "miss")
      .is("bpm", null)
      .select("spotify_id");
    expect(missUpdate.data).toEqual([{ spotify_id: "miss" }]);

    const conflict = await db.from("tracks_cache").insert(cacheRow("hit"));
    expect(conflict.error).toMatchObject({
      code: "23505",
      message: expect.stringContaining("tracks_cache_pkey"),
    });

    const upsert = await db
      .from("tracks_cache")
      .upsert({ spotify_id: "hit", bpm: 125 }, { onConflict: "spotify_id" });
    expect(upsert.error).toBeNull();
    const merged = await db
      .from("tracks_cache")
      .select("bpm, camelot_label")
      .eq("spotify_id", "hit")
      .single();
    expect(merged.data).toEqual({ bpm: 125, camelot_label: "8A" });

    await db
      .from("tracks_cache")
      .upsert(cacheRow("hit", { bpm: 99 }), { onConflict: "spotify_id", ignoreDuplicates: true });
    expect(ok(await db.from("tracks_cache").select("bpm").eq("spotify_id", "hit").single()).bpm).toBe(125);
    const bad = await db.from("tracks_cache").upsert(cacheRow("x"), { onConflict: "title" });
    expect(bad.error?.code).toBe("42P10");
  });

  it("upserts check NOT NULL on the proposed row before ON CONFLICT, like Postgres", async () => {
    const gig = ok(await db.from("gigs").insert({ client_id: A, name: "Gig" }).select("id").single()) as { id: string };
    const row = ok(
      await db.from("gig_pool_tracks").insert({ client_id: A, gig_id: gig.id, spotify_id: "sp-a", title: "a", artist: "Artist", position: 0 }).select("id").single()
    ) as { id: string };
    // The row exists, but the proposed row leaves out gig_id, title and artist: Postgres refuses before it looks for the conflict.
    const partial = await db.from("gig_pool_tracks").upsert({ id: row.id, client_id: A, position: 5 });
    expect(partial.error).toMatchObject({ code: "23502" });
    expect(ok(await db.from("gig_pool_tracks").select("position").eq("id", row.id).single())).toEqual({ position: 0 });
  });

  it("features route: ilike + not(match) + not(is) + limit", async () => {
    await db
      .from("tracks_cache")
      .insert([
        cacheRow("4uLU6hMCjMI75M1A2tKUQC", { title: "Low Tide Signals", artist: "Marlowe Vance" }),
        cacheRow("1234567890", { title: "Low Tide Signals", artist: "Marlowe Vance" }),
        cacheRow("noBpm", { title: "Low Tide Signals", artist: "Marlowe Vance", bpm: null }),
        cacheRow("other", { title: "Low Tide Signals (Dub)", artist: "Marlowe Vance" }),
      ]);
    const data = ok(
      await db
        .from("tracks_cache")
        .select("spotify_id, artist, title, bpm, musical_key, camelot_label")
        .ilike("title", "low tide SIGNALS")
        .ilike("artist", "marlowe vance")
        .not("spotify_id", "match", "^[0-9]+$")
        .not("bpm", "is", null)
        .limit(10)
    );
    expect(data.map((r: { spotify_id: string }) => r.spotify_id)).toEqual(["4uLU6hMCjMI75M1A2tKUQC"]);
  });

  it("artwork wall: not(is null) + neq('') + order desc + limit", async () => {
    await db
      .from("tracks_cache")
      .insert([
        cacheRow("a", { artwork_url: "/a.svg", cached_at: "2026-12-01T00:00:00.000Z" }),
        cacheRow("b", { artwork_url: "", cached_at: "2026-12-05T00:00:00.000Z" }),
        cacheRow("c", { artwork_url: null, cached_at: "2026-12-06T00:00:00.000Z" }),
        cacheRow("d", { artwork_url: "/d.svg", cached_at: "2026-12-04T00:00:00.000Z" }),
        cacheRow("e", { artwork_url: "/e.svg", cached_at: "2026-12-03T00:00:00.000Z" }),
      ]);
    const data = ok(
      await db
        .from("tracks_cache")
        .select("artwork_url, cached_at")
        .not("artwork_url", "is", null)
        .neq("artwork_url", "")
        .order("cached_at", { ascending: false })
        .limit(2)
    );
    expect(data.map((r: { artwork_url: string }) => r.artwork_url)).toEqual(["/d.svg", "/e.svg"]);
  });

  it("BPM/key catalog: not(is null) + or(not.is.null, not.is.null)", async () => {
    await db
      .from("tracks_cache")
      .insert([
        cacheRow("both"),
        cacheRow("keyOnly", { camelot_label: null }),
        cacheRow("camelotOnly", { musical_key: null }),
        cacheRow("neither", { musical_key: null, camelot_label: null }),
        cacheRow("noBpm", { bpm: null }),
      ]);
    const data = ok(
      await db
        .from("tracks_cache")
        .select("spotify_id")
        .not("bpm", "is", null)
        .or("musical_key.not.is.null,camelot_label.not.is.null")
    );
    expect(data.map((r: { spotify_id: string }) => r.spotify_id)).toEqual(["both", "keyOnly", "camelotOnly"]);
  });

  it("bridge / next-track caches: maybeSingle miss, upsert insert then overwrite", async () => {
    for (const table of ["bridge_cache", "next_track_cache"]) {
      expect(
        await db.from(table).select("cache_key, result, created_at").eq("cache_key", "k").maybeSingle()
      ).toMatchObject({
        data: null,
        error: null,
      });
      await db
        .from(table)
        .upsert(
          { cache_key: "k", result: { v: 1 }, created_at: "2026-12-01T00:00:00.000Z" },
          { onConflict: "cache_key" }
        );
      await db
        .from(table)
        .upsert(
          { cache_key: "k", result: { v: 2 }, created_at: "2026-12-02T00:00:00.000Z" },
          { onConflict: "cache_key" }
        );
      const { data } = await db
        .from(table)
        .select("cache_key, result, created_at")
        .eq("cache_key", "k")
        .maybeSingle();
      expect(data).toEqual({ cache_key: "k", result: { v: 2 }, created_at: "2026-12-02T00:00:00.000Z" });
    }
  });
});

describe("DJ set cycle tables", () => {
  const CYCLE_TABLES = [
    "gigs", "gig_pool_tracks", "gig_bench_tracks", "track_reactions", "taste_profiles",
    "research_runs", "perform_sessions", "perform_events", "guest_requests", "share_tokens",
  ];

  async function gig(client = A, extra: Record<string, unknown> = {}) {
    return ok(await db.from("gigs").insert({ client_id: client, name: "Friday", ...extra }).select("*").single());
  }

  it("exist with the migrations' defaults", async () => {
    for (const table of CYCLE_TABLES) expect((await db.from(table).select("*")).error).toBeNull();

    const created = await gig();
    expect(created).toMatchObject({
      name: "Friday",
      brief: "",
      brief_settings: {},
      status: "digging",
      pool_ordered: false,
      refilling: false,
      prep: {},
      gig_date: null,
      review_rating: null,
    });
    expect(created.created_at).toBe(created.updated_at);

    const pool = ok(
      await db.from("gig_pool_tracks").insert({ client_id: A, gig_id: created.id, title: "T", artist: "A" }).select("*").single()
    );
    expect(pool).toMatchObject({ position: 0, genres: [], sources: [], provider_data: {}, is_wildcard: false, locked: false });
    const bench = ok(
      await db.from("gig_bench_tracks").insert({ client_id: A, gig_id: created.id, title: "T", artist: "A" }).select("*").single()
    );
    expect(bench).toMatchObject({ origin: "research", rank_score: null });
    expect(bench).not.toHaveProperty("locked");

    const run = ok(await db.from("research_runs").insert({ client_id: A, gig_id: created.id }).select("*").single());
    expect(run).toMatchObject({ kind: "dig", status: "queued", stage: "", log: [], counts: {}, attempts: 0, lease_owner: null });

    const taste = ok(await db.from("taste_profiles").insert({ client_id: A }).select("*").single());
    expect(taste).toMatchObject({ answers: {}, learned: { artists: {}, styles: {}, notes: [] }, export_settings: {} });

    const session = ok(await db.from("perform_sessions").insert({ client_id: A, gig_id: created.id }).select("*").single());
    expect(session).toMatchObject({ mode: "perform", status: "live", plan: [], settings: {} });
    const event = ok(
      await db.from("perform_events").insert({ client_id: A, session_id: session.id, type: "track_started" }).select("*").single()
    );
    expect(event).toMatchObject({ source: "manual", payload: {}, deck: null });
    const reaction = ok(
      await db.from("track_reactions").insert({ client_id: A, reaction: "fire", title: "T", artist: "A" }).select("*").single()
    );
    expect(reaction).toMatchObject({ context: "dig", track: {}, gig_id: null });
    const request = ok(
      await db.from("guest_requests").insert({ client_id: A, session_id: session.id, title: "T", artist: "A" }).select("*").single()
    );
    expect(request).toMatchObject({ kind: "request", status: "pending" });
    const token = ok(
      await db.from("share_tokens").insert({ token: "tok-0123456789abcdefghij", client_id: A, gig_id: created.id, scope: "pool" }).select("*").single()
    );
    expect(token).toMatchObject({ revoked_at: null, expires_at: null });
  });

  it("enforces not-nulls, unique track per gig and foreign keys", async () => {
    const created = await gig();
    expect((await db.from("gigs").insert({ client_id: A })).error?.code).toBe("23502");
    expect((await db.from("gigs").insert({ client_id: A, name: "x", status: null })).error?.code).toBe("23502");

    const row = { client_id: A, gig_id: created.id, title: "T", artist: "A", spotify_id: "sp1" };
    ok(await db.from("gig_pool_tracks").insert(row));
    expect((await db.from("gig_pool_tracks").insert(row)).error?.code).toBe("23505");
    ok(await db.from("gig_pool_tracks").insert([{ ...row, spotify_id: null }, { ...row, spotify_id: null }]));
    ok(await db.from("gig_bench_tracks").insert(row));

    const orphan = await db.from("gig_pool_tracks").insert({ ...row, spotify_id: "sp2", gig_id: crypto.randomUUID() });
    expect(orphan.error?.code).toBe("23503");
    const badSession = await db.from("perform_events").insert({ client_id: A, session_id: crypto.randomUUID(), type: "x" });
    expect(badSession.error?.code).toBe("23503");
  });

  it("sets updated_at on update and upsert, like the migrations' trigger", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-09T10:00:00.000Z") });
    try {
      const created = await gig();
      vi.setSystemTime(new Date("2026-12-09T11:00:00.000Z"));
      const renamed = ok(
        await db.from("gigs").update({ name: "Saturday", updated_at: "2000-01-01T00:00:00.000Z" }).eq("id", created.id).select("*").single()
      );
      expect(renamed).toMatchObject({ name: "Saturday", created_at: "2026-12-09T10:00:00.000Z", updated_at: "2026-12-09T11:00:00.000Z" });

      vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
      const taste = ok(
        await db.from("taste_profiles").upsert({ client_id: A, answers: { q1: "a" } }, { onConflict: "client_id" }).select("*").single()
      );
      expect(taste.updated_at).toBe("2026-12-09T12:00:00.000Z");
      vi.setSystemTime(new Date("2026-12-09T13:00:00.000Z"));
      const retaken = ok(
        await db.from("taste_profiles").upsert({ client_id: A, answers: { q1: "b" } }, { onConflict: "client_id" }).select("*").single()
      );
      expect(retaken).toMatchObject({ answers: { q1: "b" }, created_at: "2026-12-09T12:00:00.000Z", updated_at: "2026-12-09T13:00:00.000Z" });

      // Two updates in the same millisecond still move it on, so a compare-and-swap on it sees both.
      const again = ok(await db.from("taste_profiles").update({ answers: { q1: "a" } }).eq("client_id", A).select("updated_at").single());
      const thrice = ok(await db.from("taste_profiles").update({ answers: { q1: "b" } }).eq("client_id", A).select("updated_at").single());
      expect([again.updated_at, thrice.updated_at]).toEqual(["2026-12-09T13:00:00.001Z", "2026-12-09T13:00:00.002Z"]);

      const event = ok(await db.from("favorites").insert({ client_id: A, spotify_id: "f" }).select("*").single());
      const touched = ok(await db.from("favorites").update({ name: "n" }).eq("id", event.id).select("*").single());
      expect(touched).not.toHaveProperty("updated_at");
    } finally {
      vi.useRealTimers();
    }
  });

  it("deleting a gig cascades its rows and unlinks sets, reactions and research runs (set null)", async () => {
    const created = await gig();
    const other = await gig(A, { name: "Other" });
    const set = ok(await db.from("setlists").insert({ name: "Set", client_id: A, gig_id: created.id }).select("id").single());
    ok(await db.from("setlist_tracks").insert({ setlist_id: set.id, spotify_id: "s", position: 1 }));
    ok(await db.from("gig_pool_tracks").insert({ client_id: A, gig_id: created.id, title: "T", artist: "A" }));
    ok(await db.from("gig_pool_tracks").insert({ client_id: A, gig_id: other.id, title: "Kept", artist: "A" }));
    ok(await db.from("gig_bench_tracks").insert({ client_id: A, gig_id: created.id, title: "T", artist: "A" }));
    ok(await db.from("research_runs").insert({ client_id: A, gig_id: created.id }));
    ok(await db.from("track_reactions").insert({ client_id: A, gig_id: created.id, reaction: "ice", title: "T", artist: "A" }));
    const session = ok(await db.from("perform_sessions").insert({ client_id: A, gig_id: created.id }).select("id").single());
    ok(await db.from("perform_events").insert({ client_id: A, session_id: session.id, type: "track_started" }));
    ok(await db.from("guest_requests").insert({ client_id: A, session_id: session.id, title: "T", artist: "A" }));
    ok(await db.from("share_tokens").insert({ token: "tok-0123456789abcdefghij", client_id: A, gig_id: created.id, scope: "pool" }));
    const chill = ok(await db.from("perform_sessions").insert({ client_id: A, setlist_id: set.id, mode: "chill" }).select("id").single());

    const { data: embedded } = await db.from("gigs").select("name, setlists(name), gig_pool_tracks(count)").eq("id", created.id).single();
    expect(embedded).toEqual({ name: "Friday", setlists: [{ name: "Set" }], gig_pool_tracks: [{ count: 1 }] });

    ok(await db.from("gigs").delete().eq("id", created.id));
    const tables = mockDb().tables;
    expect(tables.setlists).toEqual([expect.objectContaining({ id: set.id, gig_id: null })]);
    expect(tables.setlist_tracks).toHaveLength(1);
    expect(tables.gig_pool_tracks.map((r) => r.title)).toEqual(["Kept"]);
    for (const table of ["gig_bench_tracks", "perform_events", "guest_requests", "share_tokens"] as const) {
      expect(tables[table]).toEqual([]);
    }
    // Research runs stay (the spend caps count them), unlinked.
    expect(tables.research_runs).toEqual([expect.objectContaining({ gig_id: null })]);
    expect(tables.perform_sessions.map((r) => r.id)).toEqual([chill.id]);
    expect(tables.track_reactions).toEqual([expect.objectContaining({ reaction: "ice", gig_id: null })]);

    ok(await db.from("setlists").delete().eq("id", set.id));
    expect(mockDb().tables.perform_sessions).toEqual([expect.objectContaining({ id: chill.id, setlist_id: null })]);
  });

  it("set null on delete doesn't leak into the committed DB when the delete fails", async () => {
    const created = await gig();
    await gig(A, { name: "Second" });
    ok(await db.from("setlists").insert({ name: "Set", client_id: A, gig_id: created.id }));
    const before = mockDb().tables.setlists[0];
    // The delete stages a set-null, then .single() on two deleted rows fails before commit.
    const failed = await db.from("gigs").delete().eq("client_id", A).select("id").single();
    expect(failed.error?.code).toBe("PGRST116");
    expect(mockDb().tables.gigs).toHaveLength(2);
    expect(mockDb().tables.setlists[0]).toBe(before);
    expect(before.gig_id).toBe(created.id);
  });

  it("returns null for a column missing from an older persisted row", async () => {
    mockDb().tables.setlists.push({ id: "legacy", name: "Old", created_at: null, client_id: A });
    expect(ok(await db.from("setlists").select("id, gig_id").eq("id", "legacy").single())).toEqual({ id: "legacy", gig_id: null });
  });
});

describe("filters and modifiers", () => {
  beforeEach(async () => {
    await db.from("tracks_cache").insert([
      cacheRow("a", {
        bpm: 120,
        popularity: 10,
        genres: ["deep house", "house"],
        cached_at: "2026-12-01T00:00:00.000Z",
      }),
      cacheRow("b", {
        bpm: 124,
        popularity: null,
        genres: ["uk garage"],
        cached_at: "2026-12-02T00:00:00.000Z",
      }),
      cacheRow("c", { bpm: 128, popularity: 50, genres: ["house"], cached_at: "2026-12-03T00:00:00.000Z" }),
      cacheRow("d", { bpm: null, popularity: 30, genres: [], cached_at: "2026-12-04T00:00:00.000Z" }),
    ]);
  });

  const ids = (result: { data: unknown }) =>
    (result.data as { spotify_id: string }[]).map((r) => r.spotify_id);
  const q = () => db.from("tracks_cache").select("spotify_id");

  it("comparisons coerce numbers and timestamps, and never match NULL", async () => {
    expect(ids(await q().gt("bpm", 120))).toEqual(["b", "c"]);
    expect(ids(await q().gte("bpm", "124").lte("bpm", 128))).toEqual(["b", "c"]);
    expect(ids(await q().lt("cached_at", "2026-12-02T00:00:00+00:00"))).toEqual(["a"]);
    expect(ids(await q().neq("bpm", 124))).toEqual(["a", "c"]);
    expect(ids(await q().not("bpm", "eq", 124))).toEqual(["a", "c"]);
    expect(ids(await q().is("popularity", null))).toEqual(["b"]);
    expect(ids(await q().in("bpm", [120, 128]))).toEqual(["a", "c"]);
    expect(ids(await q().filter("bpm", "not.in", "(120,128)"))).toEqual(["b"]);
    expect(ids(await q().match({ bpm: 124, camelot_label: "8A" }))).toEqual(["b"]);
  });

  it("like / ilike wildcards, regex match, array containment", async () => {
    await db.from("tracks_cache").update({ title: "Night Garden" }).eq("spotify_id", "a");
    expect(ids(await q().like("title", "Night%"))).toEqual(["a"]);
    expect(ids(await q().like("title", "night%"))).toEqual([]);
    expect(ids(await q().ilike("title", "%GARD_N"))).toEqual(["a"]);
    expect(ids(await q().filter("spotify_id", "imatch", "^[AB]$"))).toEqual(["a", "b"]);
    expect(ids(await q().contains("genres", ["house"]))).toEqual(["a", "c"]);
    expect(ids(await q().filter("genres", "cs", "{deep house,house}"))).toEqual(["a"]);
    expect(ids(await q().overlaps("genres", ["uk garage", "deep house"]))).toEqual(["a", "b"]);
    expect(ids(await q().containedBy("genres", ["house", "techno"]))).toEqual(["c", "d"]);
  });

  it("or() with nested and() groups and quoted values", async () => {
    expect(ids(await q().or('bpm.gte.128,and(popularity.lt.20,camelot_label.eq."8A")'))).toEqual(["a", "c"]);
    expect(ids(await q().or("not.and(bpm.gt.100,bpm.lt.125)"))).toEqual(["c"]);
  });

  it("orders with Postgres NULL placement, multiple keys, range and exact count", async () => {
    expect(ids(await q().order("bpm"))).toEqual(["a", "b", "c", "d"]);
    expect(ids(await q().order("bpm", { ascending: false }))).toEqual(["d", "c", "b", "a"]);
    expect(ids(await q().order("bpm", { ascending: true, nullsFirst: true }))).toEqual(["d", "a", "b", "c"]);
    await db.from("tracks_cache").update({ bpm: 124 }).eq("spotify_id", "c");
    expect(ids(await q().order("bpm").order("spotify_id", { ascending: false }))).toEqual([
      "a",
      "c",
      "b",
      "d",
    ]);

    const page = await db
      .from("tracks_cache")
      .select("spotify_id", { count: "exact" })
      .order("spotify_id")
      .range(1, 2);
    expect(page.count).toBe(4);
    expect(ids(page)).toEqual(["b", "c"]);
    const head = await db.from("tracks_cache").select("*", { count: "exact", head: true }).gt("bpm", 0);
    expect(head).toMatchObject({ data: null, count: 3 });
  });
});

describe("errors", () => {
  it("are PostgREST-shaped and leave the DB unchanged", async () => {
    const missingTable = await db.from("no_such_table").select("*");
    expect(missingTable).toMatchObject({
      data: null,
      status: 404,
      error: { code: "42P01", message: 'relation "public.no_such_table" does not exist' },
    });

    expect((await db.from("favorites").select("nope")).error).toMatchObject({
      code: "42703",
      message: "column favorites.nope does not exist",
    });
    expect((await db.from("favorites").select("*").eq("nope", 1)).error?.code).toBe("42703");
    expect((await db.from("favorites").insert({ client_id: A, spotify_id: "s", nope: 1 })).error?.code).toBe(
      "42703"
    );

    const notNull = await db.from("favorites").insert({ client_id: A });
    expect(notNull.error).toMatchObject({ code: "23502", message: expect.stringContaining('"spotify_id"') });

    const fk = await db
      .from("setlist_tracks")
      .insert({ setlist_id: "missing", spotify_id: "s", position: 0 });
    expect(fk.error?.code).toBe("23503");

    expect((await db.from("favorites").select("*").single()).error).toMatchObject({
      code: "PGRST116",
      details: "The result contains 0 rows",
    });
    await db.from("favorites").insert([
      { client_id: A, spotify_id: "1" },
      { client_id: A, spotify_id: "2" },
    ]);
    expect((await db.from("favorites").select("*").maybeSingle()).error?.code).toBe("PGRST116");
    const insertSingle = await db
      .from("favorites")
      .insert([
        { client_id: B, spotify_id: "1" },
        { client_id: B, spotify_id: "2" },
      ])
      .select()
      .single();
    expect(insertSingle.error?.code).toBe("PGRST116");
    expect(mockDb().tables.favorites).toHaveLength(2);

    expect((await db.from("favorites").delete()).error?.code).toBe("21000");
    expect((await db.from("favorites").update({ name: "x" })).error?.code).toBe("21000");
    expect(mockDb().tables.favorites).toHaveLength(2);
  });

  it("throws for syntax the mock doesn't implement", () => {
    expect(() => db.from("favorites").select("*").filter("spotify_id", "fts", "x")).toThrow(
      /Unsupported filter operator "fts"/
    );
    expect(() => db.from("favorites").select("*").or("broken")).toThrow(/Unparseable filter/);
  });
});

describe("persistence (MOCK_DB_FILE)", () => {
  it("writes JSON and reloads it, including seeded clients", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mock-db-"));
    const file = join(dir, "db.json");
    try {
      vi.stubEnv("MOCK_DB_FILE", file);
      await db.from("favorites").insert({ client_id: A, spotify_id: "kept" });
      flushMockDb();
      expect(JSON.parse(readFileSync(file, "utf8")).seededClients).toEqual([A]);

      resetMockDb();
      const { data } = await db.from("favorites").select("spotify_id").eq("client_id", A);
      expect(data).toEqual([{ spotify_id: "kept" }]);

      writeFileSync(file, "{not json");
      resetMockDb();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      expect((await db.from("favorites").select("*")).data).toEqual([]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("Ignoring unreadable"), expect.anything());
      warn.mockRestore();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("rpc (research run claims)", () => {
  async function run(extra: Record<string, unknown> = {}) {
    const gig = ok(await db.from("gigs").insert({ client_id: A, name: "Friday" }).select("id").single());
    return ok(await db.from("research_runs").insert({ client_id: A, gig_id: gig.id, ...extra }).select("*").single());
  }

  afterEach(() => vi.useRealTimers());

  it("research_runs has Phase 2's state columns and a self reference that is set null on delete", async () => {
    const source = await run({ searches: 3, candidates: [{ title: "T" }] });
    expect(source).toMatchObject({ candidates: [{ title: "T" }], cursor: 0, searches: 3, cached_from: null });
    const cached = await run({ cached_from: source.id });
    ok(await db.from("research_runs").delete().eq("id", source.id).select("id"));
    expect(ok(await db.from("research_runs").select("cached_from").eq("id", cached.id).single())).toEqual({ cached_from: null });

    // Deleting a gig keeps its runs, unlinked, and the cache link between them.
    const again = await run();
    const reuse = ok(
      await db.from("research_runs").insert({ client_id: A, gig_id: again.gig_id, cached_from: again.id }).select("id").single()
    );
    ok(await db.from("gigs").delete().eq("id", again.gig_id).select("id"));
    expect(ok(await db.from("research_runs").select("id, gig_id, cached_from").in("id", [again.id, reuse.id]).order("created_at"))).toEqual(
      expect.arrayContaining([
        { id: again.id, gig_id: null, cached_from: null },
        { id: reuse.id, gig_id: null, cached_from: again.id },
      ])
    );
  });

  it("claim_research_run: queued runs, then only expired leases, like the migration", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T21:30:00Z") });
    const queued = await run();
    const claim = (worker: string, runId?: string, lease?: number) =>
      db.rpc("claim_research_run", { p_worker: worker, p_lease_seconds: lease, p_run_id: runId ?? null });

    const first = ok(await claim("w1", queued.id, 60)) as Record<string, unknown>[];
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      id: queued.id,
      status: "running",
      lease_owner: "w1",
      attempts: 1,
      lease_expires_at: "2026-12-09T21:31:00.000Z",
      started_at: "2026-12-09T21:30:00.000Z",
    });
    expect(ok(await claim("w2", queued.id))).toEqual([]);
    expect(ok(await db.rpc("heartbeat_research_run", { p_run_id: queued.id, p_worker: "w2" }))).toBe(false);
    expect(ok(await db.rpc("heartbeat_research_run", { p_run_id: queued.id, p_worker: "w1", p_lease_seconds: 1 }))).toBe(true);
    expect(ok(await db.from("research_runs").select("lease_expires_at").eq("id", queued.id).single())).toEqual({
      lease_expires_at: "2026-12-09T21:30:05.000Z",
    });

    vi.setSystemTime(new Date("2026-12-09T21:30:06Z"));
    const second = ok(await claim("w2", undefined, 5000)) as Record<string, unknown>[];
    expect(second[0]).toMatchObject({
      id: queued.id,
      lease_owner: "w2",
      attempts: 2,
      started_at: "2026-12-09T21:30:00.000Z",
      lease_expires_at: "2026-12-09T21:45:06.000Z",
    });
    expect(ok(await db.rpc("heartbeat_research_run", { p_run_id: queued.id, p_worker: "w1" }))).toBe(false);

    ok(await db.from("research_runs").update({ status: "succeeded" }).eq("id", queued.id).select("id"));
    expect(ok(await claim("w3"))).toEqual([]);
  });

  it("recs_record_reaction: saves a reaction and the taste together, only from a current read, like the migration", async () => {
    const save = (args: Record<string, unknown>) =>
      db.rpc("recs_record_reaction", {
        p_client_id: A,
        p_context: "recs",
        p_gig_id: null,
        p_spotify_id: "sp1",
        p_kinds: ["fire", "ice"],
        p_standing: [],
        p_row: null,
        p_learned: null,
        p_overflow: null,
        p_taste_updated_at: null,
        ...args,
      });
    const fire = { reaction: "fire", track_key: "t::a", title: "T", artist: "A", track: { genres: ["house"] } };
    const learned = { artists: { a: 1 }, styles: {}, notes: [] };
    const standing = async () => ok(await db.from("track_reactions").select("id, reaction, context, track").eq("client_id", A).eq("spotify_id", "sp1"));
    const taste = async () =>
      (await db.from("taste_profiles").select("learned, learned_overflow, updated_at").eq("client_id", A).maybeSingle()).data as Record<string, unknown> | null;

    expect(ok(await save({ p_row: fire, p_learned: learned, p_overflow: { artists: { a: 2 }, styles: {} } }))).toBe(true);
    const [first] = await standing();
    expect(first).toMatchObject({ reaction: "fire", context: "recs", track: fire.track });
    const profile = (await taste())!;
    expect(profile).toMatchObject({ learned, learned_overflow: { artists: { a: 2 }, styles: {} } });

    // Worked out from a stale read: the rows or the taste moved on. Nothing changes.
    expect(await save({ p_row: fire, p_learned: learned })).toMatchObject({ data: false });
    expect(await save({ p_standing: [first.id], p_learned: {}, p_taste_updated_at: "2000-01-01T00:00:00.000Z" })).toMatchObject({ data: false });
    expect(await standing()).toHaveLength(1);

    // Two saves from one read, in the same millisecond: the first moves the taste on, so the second is refused.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(String(profile.updated_at)) });
    try {
      expect(ok(await save({ p_standing: [first.id], p_learned: { artists: {}, styles: {}, notes: [] }, p_taste_updated_at: profile.updated_at }))).toBe(true);
      // Another track's 🔥, worked out from the same taste: its rows are current, the taste isn't.
      expect(await save({ p_learned: { artists: { a: 2 }, styles: {}, notes: [] }, p_taste_updated_at: profile.updated_at })).toMatchObject({ data: false });
    } finally {
      vi.useRealTimers();
    }
    expect(await standing()).toEqual([]);
    expect((await taste())!.learned).toEqual({ artists: {}, styles: {}, notes: [] });

    // Dig's: its own context and gig, where 🔥 and 👍 stand. A recs row for the same track isn't one of them.
    const gig = ok(await db.from("gigs").insert({ client_id: A, name: "Friday" }).select("id").single());
    expect(ok(await save({ p_row: fire }))).toBe(true);
    const dig = { p_context: "dig", p_gig_id: gig.id, p_kinds: ["fire", "keep"] };
    expect(ok(await save({ ...dig, p_row: { ...fire, reaction: "keep" } }))).toBe(true);
    const kept = ok(await db.from("track_reactions").select("id, context, gig_id, reaction").eq("client_id", A).eq("context", "dig"));
    expect(kept).toEqual([{ id: expect.any(String), context: "dig", gig_id: gig.id, reaction: "keep" }]);
    expect(await save({ ...dig, p_row: fire })).toMatchObject({ data: false });
    expect(ok(await save({ ...dig, p_standing: [kept[0].id], p_row: fire }))).toBe(true);
    expect(ok(await db.from("track_reactions").select("context, reaction").eq("client_id", A).order("context"))).toEqual([
      { context: "dig", reaction: "fire" },
      { context: "recs", reaction: "fire" },
    ]);
  });

  it("unknown functions fail like PostgREST before a migration", async () => {
    const { data, error } = await db.rpc("shared_backup", { p_token: "x" });
    expect(data).toBeNull();
    expect(error).toMatchObject({ code: "PGRST202" });
  });
});

describe("rpc (share reads, like 20261209020300_cycle_share.sql and 20261209040000_review_share.sql)", () => {
  const T = (name: string) => `tok-${name}-0123456789abcdefghij`;
  const snap = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ spotify_id: id, name, artist: "Artist", image: null, bpm: 124, camelot_label: "8A", duration_ms: 300000, ...extra });

  async function playedGig(client: string, name: string) {
    const gig = ok(await db.from("gigs").insert({ client_id: client, name, brief: "private brief", venue_notes: "door code", mix_url: "https://soundcloud.com/dj/set" }).select("id").single());
    ok(await db.from("gig_pool_tracks").insert([
      { client_id: client, gig_id: gig.id, position: 1, spotify_id: "p2", title: "Pool Two", artist: "A" },
      { client_id: client, gig_id: gig.id, position: 0, spotify_id: "p1", title: "Pool One", artist: "A" },
    ]).select("id"));
    ok(await db.from("gig_bench_tracks").insert({ client_id: client, gig_id: gig.id, spotify_id: "b1", title: "Bench Secret", artist: "B" }).select("id"));
    const session = (mode: string, status: string, started_at: string, plan: unknown[] = []) =>
      db.from("perform_sessions").insert({ client_id: client, gig_id: gig.id, mode, status, started_at, plan }).select("id").single();
    const early = ok(await session("perform", "ended", "2026-12-05T21:00:00Z"));
    const set = ok(await session("perform", "ended", "2026-12-05T22:00:00Z", [snap("s1", "One"), snap("unplayed", "Never Played Secret")]));
    const live = ok(await session("perform", "live", "2026-12-06T10:00:00Z"));
    const chill = ok(await session("chill", "ended", "2026-12-07T10:00:00Z"));
    const event = (session_id: string, type: string, at: string, position: number | null, track: unknown, payload: Record<string, unknown> = {}) => ({ client_id: client, session_id, type, at, position, track, payload, spotify_id: (track as { spotify_id?: string } | null)?.spotify_id ?? null });
    ok(await db.from("perform_events").insert([
      event(early.id, "track_started", "2026-12-05T21:00:00Z", 0, snap("e1", "Early")),
      event(set.id, "track_started", "2026-12-05T22:10:00Z", 1, snap("s2", "Request", { secret: "extra-field" }), { request_id: "req-uuid-secret", guest: "Guest Secret" }),
      event(set.id, "track_started", "2026-12-05T22:00:00Z", 0, snap("s1", "One")),
      event(set.id, "request_accepted", "2026-12-05T22:09:00Z", 1, snap("s2", "Request"), { request_id: "req-uuid-secret", guest: "Guest Secret", score: 80 }),
      event(set.id, "crowd_reaction", "2026-12-05T22:11:00Z", 1, null, { counts: { fire: 2, ice: 0, hands: 0 } }),
      event(set.id, "track_started", "2026-12-05T22:20:00Z", 2, snap("s3", "Off"), { off_plan: "bench" }),
      event(set.id, "session_ended", "2026-12-05T23:00:00Z", null, null, { counts: { played: 3 } }),
      event(live.id, "track_started", "2026-12-06T10:00:00Z", 0, snap("l1", "Rehearsal")),
      event(chill.id, "track_started", "2026-12-07T10:00:00Z", 0, snap("c1", "Chill")),
    ]).select("id"));
    return gig.id as string;
  }

  async function token(client: string, gigId: string, scope: string, name: string, extra: Record<string, unknown> = {}) {
    ok(await db.from("share_tokens").insert({ token: T(name), client_id: client, gig_id: gigId, scope, ...extra }).select("token"));
    return T(name);
  }

  it("shared_tracklist: the gig's public fields and its latest ended Perform-mode set, nothing private", async () => {
    const gig = await playedGig(A, "Played Night");
    const tok = await token(A, gig, "tracklist", "a-tl");
    const view = ok(await db.rpc("shared_tracklist", { p_token: tok })) as SharedTracklistRow;
    expect(Object.keys(view).sort()).toEqual(["events", "gig", "session"]);
    expect(view.gig).toEqual({ name: "Played Night", gig_date: null, start_time: null, end_time: null, status: "digging", mix_url: "https://soundcloud.com/dj/set" });
    // The plan keeps only what was played (the never-played entry stays private).
    expect(view.session).toMatchObject({ started_at: "2026-12-05T22:00:00Z", status: "ended", plan: ["s1"] });
    expect(view.events.map((e) => `${e.type}:${e.track?.name ?? ""}`)).toEqual(["track_started:One", "track_started:Request", "track_started:Off", "session_ended:"]);
    expect(view.events[1].payload).toEqual({ off_plan: null, request: true });
    expect(view.events[2].payload).toEqual({ off_plan: "bench", request: false });
    expect(Object.keys(view.events[1].track!).sort()).toEqual(["artist", "bpm", "camelot_label", "duration_ms", "image", "name", "spotify_id"]);
    const text = JSON.stringify(view);
    for (const secret of ["client_id", A, gig, "private brief", "door code", "Guest Secret", "req-uuid-secret", "Never Played Secret", "extra-field", "counts", "Bench Secret"]) expect(text).not.toContain(secret);
  });

  it("shared_tracklist: null for pool, revoked, expired, unknown tokens; scoped to exactly its gig", async () => {
    const gig = await playedGig(A, "Played Night");
    const other = await playedGig(A, "Other Night");
    const theirs = await playedGig(B, "B Night");
    const tracklist = async (tok: string) => ok(await db.rpc("shared_tracklist", { p_token: tok })) as SharedTracklistRow;
    const otherView = await tracklist(await token(A, other, "tracklist", "a-other"));
    expect([otherView.gig.name, otherView.events.map((e) => e.track?.name).join()]).toEqual(["Other Night", "One,Request,Off,"]);
    expect((await tracklist(await token(B, theirs, "tracklist", "b-tl"))).gig.name).toBe("B Night");
    for (const tok of [
      await token(A, gig, "pool", "a-pool"),
      await token(A, gig, "tracklist", "a-revoked", { revoked_at: new Date().toISOString() }),
      await token(A, gig, "tracklist", "a-expired", { expires_at: new Date(Date.now() - 1000).toISOString() }),
      T("unknown"),
      null,
    ]) {
      const { data, error } = await db.rpc("shared_tracklist", { p_token: tok });
      expect(error).toBeNull();
      expect(data).toBeNull();
    }
  });

  it("shared_tracklist: an unplayed gig has session null and no events", async () => {
    const gig = ok(await db.from("gigs").insert({ client_id: A, name: "Soon" }).select("id").single());
    expect(ok(await db.rpc("shared_tracklist", { p_token: await token(A, gig.id, "tracklist", "a-soon") }))).toMatchObject({ gig: { name: "Soon" }, session: null, events: [] });
  });

  it("shared_gig: the pool in order for a pool token only (a tracklist token gets null, as in 20261209060000); no bench, notes or ids", async () => {
    const gig = await playedGig(A, "Played Night");
    const view = ok(await db.rpc("shared_gig", { p_token: await token(A, gig, "pool", "a-pool") })) as SharedPoolRow;
    expect(Object.keys(view).sort()).toEqual(["gig", "pool", "scope"]);
    expect(view.scope).toBe("pool");
    expect(view.gig.name).toBe("Played Night");
    expect(view.pool.map((p) => p.title)).toEqual(["Pool One", "Pool Two"]);
    expect(view.pool[0]).not.toHaveProperty("id");
    const text = JSON.stringify(view);
    for (const secret of ["client_id", A, gig, "door code", "Bench Secret", "mix_url"]) expect(text).not.toContain(secret);
    expect((await db.rpc("shared_gig", { p_token: await token(A, gig, "tracklist", "a-tl") })).data).toBeNull();
    expect((await db.rpc("shared_gig", { p_token: await token(A, gig, "crowd", "a-crowd", { session_id: null }) })).data).toBeNull();
  });
});
