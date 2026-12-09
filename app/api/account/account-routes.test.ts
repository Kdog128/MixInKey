import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as status, DELETE as signOut } from "@/app/api/account/route";
import { POST as claim } from "@/app/api/account/claim/route";
import { GET as startProvider, POST as startEmail } from "@/app/api/auth/account/route";
import { GET as callback } from "@/app/api/auth/callback/account/route";
import { GET as verify } from "@/app/api/mock/account/verify/route";
import type { AccountStatus } from "@/lib/account/model";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { mockUserId } from "@/lib/mock/providers/supabase-auth";

/** The cookie jar of the browser making the request (`device` swaps it). */
let jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, options?: { maxAge?: number }) => (value && options?.maxAge !== 0 ? jar.set(name, value) : jar.delete(name)),
    delete: (name: string) => jar.delete(name),
  }),
}));

const ORIGIN = "http://127.0.0.1:3300";
const LAPTOP = "11111111-1111-4111-8111-111111111111";
const PHONE = "22222222-2222-4222-8222-222222222222";
const STRANGER = "33333333-3333-4333-8333-333333333333";
const jars = new Map<string, Map<string, string>>();
let clientId = LAPTOP;
const device = (id: string) => {
  clientId = id;
  jar = jars.get(id) ?? new Map();
  jars.set(id, jar);
};

const req = (url: string, init: RequestInit = {}) =>
  new NextRequest(url.startsWith("http") ? url : `${ORIGIN}${url}`, {
    ...init,
    headers: { host: "127.0.0.1:3300", "x-client-id": clientId, "content-type": "application/json", ...init.headers },
  } as never);

/** Magic link end to end: ask → the mock "email" link → callback. */
async function signIn(email: string) {
  const sent = await (await startEmail(req("/api/auth/account", { method: "POST", body: JSON.stringify({ email, return_to: "/settings" }) }))).json();
  const click = (await verify(req(sent.mock_link))).headers.get("location")!;
  return callback(req(click));
}
const account = async () => (await (await status(req("/api/account"))).json()) as AccountStatus;
const claimAs = async (mode: "claim" | "merge") => {
  const res = await claim(req("/api/account/claim", { method: "POST", body: JSON.stringify({ mode }) }));
  return { status: res.status, body: await res.json() };
};
const gigNames = async (id: string) =>
  ((await createMockSupabaseClient().from("gigs").select("name").eq("client_id", id)).data as { name: string }[]).map((g) => g.name).sort();

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

beforeEach(async () => {
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  vi.stubEnv("ACCOUNTS", "");
  vi.stubEnv("MOCK_FAIL", "");
  resetMockDb();
  jars.clear();
  device(LAPTOP);
  await createMockSupabaseClient().from("gigs").insert([
    { client_id: LAPTOP, name: "Laptop gig" },
    { client_id: PHONE, name: "Phone gig" },
    { client_id: STRANGER, name: "Stranger gig" },
  ]);
});

describe("accounts (Supabase Auth, mock mode)", () => {
  it("signs in with a magic link (PKCE) and keeps the tokens sealed", async () => {
    const res = await signIn("dj@example.com");
    expect(res.headers.get("location")).toBe(`${ORIGIN}/settings?account=signed_in`);
    expect(jar.has("mik_account_login")).toBe(false);
    expect(jar.get("mik_account")).not.toMatch(/mock-access|mock-refresh/);
    const body = await account();
    expect(body).toMatchObject({ enabled: true, mock: true, providers: ["google"], user: { id: mockUserId("dj@example.com"), email: "dj@example.com" }, needs_update: false });
    expect(body.preview).toMatchObject({ canonical_client_id: null, claim: null, device: { gigs: 1 } });
    expect(JSON.stringify(body)).not.toMatch(/mock-access|mock-refresh|access_token/);
  });

  it("claims once; a second claim is a no-op with the same result", async () => {
    await signIn("dj@example.com");
    const first = await claimAs("claim");
    expect(first).toMatchObject({ status: 200, body: { status: "claimed", canonical_client_id: LAPTOP, moved: { gigs: 1 } } });
    const again = await claimAs("claim");
    expect(again.body).toEqual({ ...first.body, status: "already" });
    expect((await account()).preview).toMatchObject({ canonical_client_id: LAPTOP, claim: { mine: true, mode: "claim" } });
  });

  it("a second device chooses: merge moves its rows, or it adopts the account's id with no write", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(PHONE);
    await signIn("dj@example.com");
    expect((await account()).preview).toMatchObject({ canonical_client_id: LAPTOP, device: { gigs: 1 }, account: { gigs: 1 } });
    expect((await claimAs("claim")).body).toEqual({ status: "needs_merge", canonical_client_id: LAPTOP });
    const merged = await claimAs("merge");
    expect(merged.body).toMatchObject({ status: "merged", canonical_client_id: LAPTOP, moved: { gigs: 1 } });
    expect(await gigNames(LAPTOP)).toEqual(["Laptop gig", "Phone gig"]);
    expect(await gigNames(PHONE)).toEqual([]);
    expect((await claimAs("merge")).body).toEqual({ ...merged.body, status: "already" });
  });

  it("another account can't claim a claimed visitor id (409) and sees none of its counts", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    jar.clear();
    await signIn("someone-else@example.com");
    expect((await account()).preview).toEqual({ canonical_client_id: null, claim: { mine: false }, device: null, account: null });
    const taken = await claimAs("claim");
    expect(taken.status).toBe(409);
    expect(taken.body.status).toBe("taken");
    expect(await gigNames(LAPTOP)).toEqual(["Laptop gig"]);
  });

  it("guest mode is unchanged: no session, no claim (401), and a stranger's data stays theirs", async () => {
    device(STRANGER);
    expect(await account()).toMatchObject({ enabled: true, user: null, preview: null });
    expect((await claimAs("claim")).status).toBe(401);
    expect(await gigNames(STRANGER)).toEqual(["Stranger gig"]);
  });

  it("signs out: the session goes, the data stays with the account", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    expect((await signOut()).status).toBe(200);
    expect(jar.has("mik_account")).toBe(false);
    expect((await account()).user).toBeNull();
    expect(await gigNames(LAPTOP)).toEqual(["Laptop gig"]);
  });

  it("refuses a forged or reused code, a bad email, an unknown provider, and a foreign mock redirect", async () => {
    await startEmail(req("/api/auth/account", { method: "POST", body: JSON.stringify({ email: "dj@example.com" }) }));
    const forged = await callback(req("/api/auth/callback/account?code=mock.wrong.ZGpAZXhhbXBsZS5jb20"));
    expect(forged.headers.get("location")).toBe(`${ORIGIN}/settings?account=state`);
    expect((await callback(req("/api/auth/callback/account?code=x"))).headers.get("location")).toBe(`${ORIGIN}/settings?account=state`);
    expect(jar.has("mik_account")).toBe(false);
    expect((await startEmail(req("/api/auth/account", { method: "POST", body: JSON.stringify({ email: "nope" }) }))).status).toBe(400);
    expect((await startProvider(req("/api/auth/account?provider=myspace"))).status).toBe(400);
    const evil = await verify(req(`/api/mock/account/verify?email=a@b.co&challenge=c&redirect_to=${encodeURIComponent("https://evil.example/api/auth/callback/account")}`));
    expect(evil.status).toBe(400);
  });

  it("signs in with an OAuth provider through the same callback", async () => {
    const authorize = (await startProvider(req("/api/auth/account?provider=google&return_to=/settings"))).headers.get("location")!;
    const back = (await verify(req(authorize))).headers.get("location")!;
    expect((await callback(req(back))).headers.get("location")).toBe(`${ORIGIN}/settings?account=signed_in`);
    expect((await account()).user?.email).toBe("google.dj@example.com");
  });

  it("is a 404 with the flag off, and says when the database update is missing", async () => {
    vi.stubEnv("ACCOUNTS", "0");
    expect((await startEmail(req("/api/auth/account", { method: "POST", body: JSON.stringify({ email: "dj@example.com" }) }))).status).toBe(404);
    expect(await account()).toMatchObject({ enabled: false, user: null });
    vi.stubEnv("ACCOUNTS", "");
    await signIn("dj@example.com");
    const mock = createMockSupabaseClient();
    const rpc = vi.spyOn(mock, "rpc").mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.claim_client_data" } } as never);
    expect((await claimAs("claim")).body).toMatchObject({ needs_update: true });
    expect((await account()).needs_update).toBe(true);
    rpc.mockRestore();
  });

  it("drops a session Supabase no longer accepts", async () => {
    await signIn("dj@example.com");
    vi.stubEnv("MOCK_FAIL", "supabase-auth:401");
    expect((await account()).user).toBeNull();
    expect(jar.has("mik_account")).toBe(false);
  });
});
