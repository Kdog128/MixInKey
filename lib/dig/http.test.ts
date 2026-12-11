import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { digForGigPage } from "@/lib/dig/http";
import { GET as statusRoute } from "@/app/api/dig/status/route";
import type { Db } from "@/lib/dig/store";
import * as supabase from "@/lib/supabase";

vi.mock("@/lib/dig/schedule", () => ({ runInBackground: vi.fn(), requestNextStep: vi.fn(), digRunScope: (id: string) => `dig-run:${id}` }));

const A = "11111111-1111-4111-8111-111111111111";

/** A database where the gig table exists but Dig's don't (migration not applied). */
function missingDig(): Db {
  const result = (table: string) =>
    table === "gigs"
      ? { data: { id: "g", name: "Gig", brief: "", brief_settings: {}, status: "digging", pool_ordered: false, refilling: false }, error: null }
      : { data: null, error: { code: "42P01", message: `relation "public.${table}" does not exist` } };
  const query = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "neq", "gt", "gte", "order", "limit", "in"]) chain[method] = () => chain;
    chain.maybeSingle = () => Promise.resolve(result(table));
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result(table)).then(resolve);
    return chain;
  };
  return { from: query, rpc: () => Promise.resolve({ data: null, error: { code: "PGRST202", message: "no function" } }) } as unknown as Db;
}

afterEach(() => vi.restoreAllMocks());

describe("graceful before the Dig migration", () => {
  it("the gig page gets dig: null with needs_migration, logged once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await digForGigPage(missingDig(), "http://localhost", A, "g")).toEqual({
      dig: null,
      dig_error: { code: "needs_migration", error: expect.stringMatching(/^Dig needs a database update/) },
    });
    await digForGigPage(missingDig(), "http://localhost", A, "g");
    expect(warn.mock.calls.filter(([m]) => String(m).startsWith("[dig]"))).toHaveLength(1);
  });

  it("status reports needs_migration instead of failing", async () => {
    vi.spyOn(supabase, "createSupabaseServerClient").mockReturnValue(missingDig() as never);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await statusRoute(new NextRequest("http://localhost/api/dig/status", { headers: { "x-client-id": A } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ paused: true, code: "needs_migration" });
  });
});
