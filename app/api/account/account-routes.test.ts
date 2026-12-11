import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as status, DELETE as signOut } from "@/app/api/account/route";
import { POST as claim } from "@/app/api/account/claim/route";
import { POST as registerKey } from "@/app/api/account/key/route";
import { GET as startProvider, POST as startEmail } from "@/app/api/auth/account/route";
import { GET as callback } from "@/app/api/auth/callback/account/route";
import { GET as verify } from "@/app/api/mock/account/verify/route";
import { GET as listGigs, POST as createGig } from "@/app/api/gigs/route";
import { GET as listFavorites } from "@/app/api/favorites/route";
import { GET as readFeed } from "@/app/api/gig-feed/route";
import { POST as makeBackupLink } from "@/app/api/backup/token/route";
import { GET as pullBackup } from "@/app/api/backup/pull/[token]/route";
import { GET as listIdeas } from "@/app/api/mashup-ideas/route";
import { GET as listVenues, POST as createVenue } from "@/app/api/venues/route";
import { POST as react } from "@/app/api/recommendations/react/route";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { POST as tick } from "@/app/api/dig/runs/[id]/tick/route";
import { forgetClaimCache, WORKER_HEADER, workerProof } from "@/lib/account/visitor";
import { forgetVerifiedSessions, VERIFY_TTL_MS, type AccountSession } from "@/lib/account/session";
import { accountsConfig, signOutAuth } from "@/lib/account/supabase-auth";
import { unseal } from "@/lib/sealed-cookie";
import type { AccountStatus } from "@/lib/account/model";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { installMockMode } from "@/lib/mock/install";
import { mockUserId } from "@/lib/mock/providers/supabase-auth";
import { resetRouteLimits } from "@/lib/rate-limit";

/** The cookie jar of the browser making the request (`device` swaps it). */
let jar = new Map<string, string>();
vi.mock("@/lib/dig/schedule", async (actual) => ({ ...(await actual<typeof import("@/lib/dig/schedule")>()), runInBackground: vi.fn() }));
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

/** Each browser's claim key (`lib/visitor-claim-key.ts`), 43 base64url characters: the device's own, whatever id it sends. */
const keyOf = (device: string) => Buffer.from(device.replace(/-/g, "")).toString("base64url");

const req = (url: string, init: RequestInit = {}) =>
  new NextRequest(url.startsWith("http") ? url : `${ORIGIN}${url}`, {
    ...init,
    headers: { host: "127.0.0.1:3300", "x-client-id": clientId, "x-claim-key": keyOf(clientId), "content-type": "application/json", ...init.headers },
  } as never);

/** Magic link end to end: ask → the mock "email" link → callback. */
async function signIn(email: string, returnTo = "/settings") {
  const sent = await (await startEmail(req("/api/auth/account", { method: "POST", body: JSON.stringify({ email, return_to: returnTo }) }))).json();
  const click = (await verify(req(sent.mock_link))).headers.get("location")!;
  return callback(req(click));
}
/** Settings' status, as the browser asks for it: claim key registered first (`lib/account/client.ts`). */
const account = async () => {
  await registerKey(req("/api/account/key", { method: "POST" }));
  return (await (await status(req("/api/account"))).json()) as AccountStatus;
};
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
  forgetClaimCache();
  forgetVerifiedSessions();
  resetRouteLimits(); // every test signs in from the same "IP"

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
    const out = await signOut(req("/api/account", { method: "DELETE" }));
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({ signed_out: true, keep_visitor: false }); // the id is the account's now: the browser starts a fresh guest
    expect(jar.has("mik_account")).toBe(false);
    expect((await account()).user).toBeNull();
    expect(await gigNames(LAPTOP)).toEqual(["Laptop gig"]);
  });

  it("signing out before claiming keeps this browser on its own guest id and data", async () => {
    await signIn("dj@example.com");
    const out = await signOut(req("/api/account", { method: "DELETE" }));
    expect(await out.json()).toEqual({ signed_out: true, keep_visitor: true });
    expect(await gigsAs(LAPTOP)).toEqual({ status: 200, code: null, names: ["Laptop gig"] });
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

  it("validates the callback's and the mock link's query strings (Zod)", async () => {
    await startEmail(req("/api/auth/account", { method: "POST", body: JSON.stringify({ email: "dj@example.com" }) }));
    // "state", not "failed": an oversized code never reaches Supabase's token endpoint.
    expect((await callback(req(`/api/auth/callback/account?code=${"c".repeat(3000)}`))).headers.get("location")).toBe(`${ORIGIN}/settings?account=state`);
    expect(jar.has("mik_account_login")).toBe(false);
    const own = encodeURIComponent(`${ORIGIN}/api/auth/callback/account`);
    for (const query of [`challenge=c&redirect_to=${own}`, `email=not-an-email&challenge=c&redirect_to=${own}`, `provider=Bad%20Name&challenge=c&redirect_to=${own}`, `email=a@b.co&redirect_to=${own}`, `email=a@b.co&challenge=c&redirect_to=nowhere`]) {
      expect((await verify(req(`/api/mock/account/verify?${query}`))).status).toBe(400);
    }
    expect((await verify(req(`/api/mock/account/verify?provider=google&challenge=c&redirect_to=${own}`))).status).toBe(307);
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

  it("keeps the session while Supabase is throttling (429) or down, and it works again after", async () => {
    await signIn("dj@example.com");
    forgetVerifiedSessions();
    for (const failure of ["supabase-auth:429", "supabase-auth:503"]) {
      vi.stubEnv("MOCK_FAIL", failure);
      expect((await account()).user, failure).toBeNull();
      expect(jar.has("mik_account"), failure).toBe(true);
    }
    vi.stubEnv("MOCK_FAIL", "");
    expect((await account()).user).toMatchObject({ email: "dj@example.com" });
  });

  it("drops a session Supabase no longer accepts", async () => {
    await signIn("dj@example.com");
    vi.stubEnv("MOCK_FAIL", "supabase-auth:401");
    expect((await account()).user).toBeNull();
    expect(jar.has("mik_account")).toBe(false);
  });
});

/** GET /api/gigs as this device, carrying `as` for the visitor id: `{ status, code, names }`. */
const gigsAs = async (as: string, path = "/api/gigs") => {
  const res = await listGigs(req(path, { headers: { "x-client-id": as } }));
  const body = await res.json();
  return { status: res.status, code: body.code ?? null, names: (body.gigs as { name: string }[] | undefined)?.map((g) => g.name).sort() ?? null };
};
const DENIED = { status: 401, code: "account_required", names: null };

describe("account sign-in lands back on this site only (pr31-2)", () => {
  it("whatever return_to says: tabs, newlines, backslashes, protocol-relative, dot segments", async () => {
    for (const [i, returnTo] of ["/\t/evil.example", "/\n/evil.example", "/\r\\evil.example", "//evil.example", "/\\evil.example", "/a/..//evil.example"].entries()) {
      jar.clear();
      resetRouteLimits(); // six sign-in emails in a row
      const location = (await signIn(`dj${i}@example.com`, returnTo)).headers.get("location")!;
      expect(new URL(location).origin, JSON.stringify(returnTo)).toBe(ORIGIN);
      expect(location, JSON.stringify(returnTo)).not.toContain("evil.example/");
    }
    // The provider start reads return_to from the query, decoded: /%09/ arrives as a tab.
    for (const payload of ["/%09/evil.example", "/%0a/evil.example", "/%0d%5Cevil.example", "//evil.example"]) {
      const res = await startProvider(req(`/api/auth/account?provider=google&return_to=${payload}`));
      expect(res.status, payload).toBe(307);
    }
  });
});

describe("a visitor id can be claimed only by the browser that holds it (claim key, pr31-3)", () => {
  /** The laptop's browser has registered its key, as the app shell does on every page. */
  const laptopRegisters = async () => expect((await (await registerKey(req("/api/account/key", { method: "POST" }))).json())).toEqual({ registered: true });

  it("an account that learns the laptop's id can neither claim nor merge it, nor see what it holds", async () => {
    await laptopRegisters();
    device(STRANGER);
    await signIn("thief@example.com");
    const asLaptop = { headers: { "x-client-id": LAPTOP } };
    for (const mode of ["claim", "merge"] as const) {
      const res = await claim(req("/api/account/claim", { method: "POST", ...asLaptop, body: JSON.stringify({ mode }) }));
      expect(res.status, mode).toBe(403);
      expect((await res.json()).code).toBe("claim_key");
    }
    expect((await (await status(req("/api/account", asLaptop))).json()).preview).toBeNull();
    // Nothing changed hands: the laptop's data is still the laptop's guest data.
    expect((await createMockSupabaseClient().from("client_claims").select("client_id")).data).toEqual([]);
    device(LAPTOP);
    expect(await gigsAs(LAPTOP)).toEqual({ status: 200, code: null, names: ["Laptop gig"] });
    await signIn("dj@example.com");
    expect((await account()).preview).not.toBeNull();
    expect((await claimAs("claim")).body).toMatchObject({ status: "claimed" });
  });

  it("the first key registered for an id stays; the same key again is fine, another is refused", async () => {
    await laptopRegisters();
    await laptopRegisters();
    device(STRANGER);
    const res = await registerKey(req("/api/account/key", { method: "POST", headers: { "x-client-id": LAPTOP } }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("claim_key_taken");
    const rows = (await createMockSupabaseClient().from("visitor_claim_keys").select("visitor_id, key_hash")).data as { visitor_id: string; key_hash: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].visitor_id).toBe(LAPTOP);
    expect(rows[0].key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(keyOf(LAPTOP));
  });

  it("a claim without a key is refused; an id nobody registered takes the claiming browser's key", async () => {
    await signIn("dj@example.com");
    const bare = await claim(req("/api/account/claim", { method: "POST", headers: { "x-claim-key": "" }, body: JSON.stringify({ mode: "claim" }) }));
    expect(bare.status).toBe(403);
    expect((await claimAs("claim")).body).toMatchObject({ status: "claimed" });
    expect((await createMockSupabaseClient().from("visitor_claim_keys").select("visitor_id")).data).toEqual([{ visitor_id: LAPTOP }]);
  });

  it("registers no key for an id an account already claimed", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(STRANGER);
    const res = await registerKey(req("/api/account/key", { method: "POST", headers: { "x-client-id": PHONE } }));
    expect(await res.json()).toEqual({ registered: true });
    const claimed = await registerKey(req("/api/account/key", { method: "POST", headers: { "x-client-id": LAPTOP } }));
    expect(await claimed.json()).toEqual({ registered: false, claimed: true });
  });

  it("What's Next's routes are bound too: a stranger's 🔥 on the account's id is refused", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(STRANGER);
    const res = await react(req("/api/recommendations/react", { method: "POST", headers: { "x-client-id": LAPTOP }, body: JSON.stringify({ track: { spotify_id: "sp1", name: "Song", artist: "Artist" }, reaction: "fire" }) }));
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("account_required");
  });
});

describe("claimed visitor ids are bound to their account (Phase 8)", () => {
  it("a claimed id opens its data only with that account's session", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    expect(await gigsAs(LAPTOP)).toEqual({ status: 200, code: null, names: ["Laptop gig"] });
    device(STRANGER); // no session
    expect(await gigsAs(LAPTOP)).toEqual(DENIED);
    expect(await gigsAs(PHONE, `/api/gigs?client_id=${LAPTOP}`)).toEqual({ status: 200, code: null, names: ["Phone gig"] });
    const viaQuery = await listGigs(req(`/api/gigs?client_id=${LAPTOP}`, { headers: { "x-client-id": "" } }));
    expect(viaQuery.status).toBe(401);
    const write = await createGig(req("/api/gigs", { method: "POST", headers: { "x-client-id": LAPTOP }, body: JSON.stringify({ name: "Planted" }) }));
    expect(write.status).toBe(401);
    expect(await gigNames(LAPTOP)).toEqual(["Laptop gig"]);
    const favorites = await listFavorites(req("/api/favorites", { headers: { "x-client-id": LAPTOP } }));
    expect(favorites.status).toBe(401);
    expect(favorites.headers.get("cache-control")).toBe("no-store");
  });

  it("the other tracks' routes (feed, venues, mashup ideas) are bound too", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    const as = (id: string) => ({ headers: { "x-client-id": id } });
    expect((await listVenues(req("/api/venues", as(LAPTOP)))).status).toBe(200);
    device(STRANGER); // no session
    for (const res of [
      await readFeed(req("/api/gig-feed", as(LAPTOP))),
      await listVenues(req("/api/venues", as(LAPTOP))),
      await createVenue(req("/api/venues", { method: "POST", ...as(LAPTOP), body: JSON.stringify({ name: "Planted" }) })),
      await listIdeas(req("/api/mashup-ideas", as(LAPTOP))),
    ]) {
      expect(res.status).toBe(401);
      expect((await res.json()).code).toBe("account_required");
    }
  });

  it("every visitor-data route reads the visitor through readVisitor (the account binding), never the raw id", () => {
    const routes = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? routes(path) : entry.name === "route.ts" ? [path] : [];
      });
    // The account routes read the raw id on purpose (the claim itself); these routes use it only as a rate-limit key and read no visitor data.
    const allowed = new Set(["app/api/recommendations/agent/route.ts", "app/api/recommendations/tracklists/route.ts", "app/api/studio/suggest/route.ts"]);
    const raw = routes("app/api").filter((path) => !path.startsWith(join("app", "api", "account")) && !allowed.has(path) && readFileSync(path, "utf8").includes("readVisitorClientId("));
    expect(raw).toEqual([]);
  });

  it("a replayed cookie stops working once its session is signed out", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    const copied = jar.get("mik_account")!;
    expect(await gigsAs(LAPTOP)).toMatchObject({ status: 200 });
    expect((await signOut(req("/api/account", { method: "DELETE" }))).status).toBe(200);
    jar.set("mik_account", copied); // someone kept a copy of the cookie
    expect(await gigsAs(LAPTOP)).toEqual(DENIED);
    expect(jar.has("mik_account")).toBe(false); // and it's cleared on sight
  });

  it("a session revoked elsewhere is refused once this server's check expires", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    expect(await gigsAs(LAPTOP)).toMatchObject({ status: 200 });
    // Signed out on another server instance: Supabase revokes it, this instance still trusts its last check.
    const session = unseal<AccountSession>(jar.get("mik_account"), accountsConfig().secret)!;
    await signOutAuth(accountsConfig(), session.tokens.access_token);
    expect(await gigsAs(LAPTOP)).toMatchObject({ status: 200 });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + VERIFY_TTL_MS + 1_000 });
    try {
      expect(await gigsAs(LAPTOP)).toEqual(DENIED);
    } finally {
      vi.useRealTimers();
    }
  });

  it("another account's session doesn't open it", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(STRANGER);
    await signIn("someone-else@example.com");
    expect(await gigsAs(LAPTOP)).toEqual(DENIED);
    expect(await gigsAs(STRANGER)).toEqual({ status: 200, code: null, names: ["Stranger gig"] });
  });

  it("binds a merged device id too, and the account's id works on the second device", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(PHONE);
    await signIn("dj@example.com");
    await claimAs("merge");
    expect(await gigsAs(LAPTOP)).toEqual({ status: 200, code: null, names: ["Laptop gig", "Phone gig"] });
    expect(await gigsAs(PHONE)).toEqual({ status: 200, code: null, names: [] });
    jar.clear();
    expect(await gigsAs(PHONE)).toEqual(DENIED);
    expect(await gigsAs(LAPTOP)).toEqual(DENIED);
  });

  it("a merge turns the device's backup link off instead of moving it onto the account", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(PHONE);
    const { token } = await (await makeBackupLink(req("/api/backup/token", { method: "POST", body: JSON.stringify({}) }))).json();
    const pull = () => pullBackup(req(`/api/backup/pull/${token}`), { params: Promise.resolve({ token }) });
    expect((await pull()).status).toBe(200);
    await signIn("dj@example.com");
    const merged = await claimAs("merge");
    expect(merged.body).toMatchObject({ status: "merged", kept: { share_tokens: 1 } });
    const res = await pull(); // it would now export the whole account
    expect(res.status).toBe(404);
  });

  it("tells Settings when this browser's id is locked (claimed, not signed in as its account)", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    expect((await account()).locked).toBe(false);
    jar.clear();
    expect(await account()).toMatchObject({ user: null, locked: true });
    device(STRANGER);
    expect((await account()).locked).toBe(false);
    await signIn("someone-else@example.com");
    expect((await status(req("/api/account", { headers: { "x-client-id": LAPTOP } })).then((r) => r.json())).locked).toBe(true);
  });

  it("lets the Dig worker's own self-call through with its proof for that run only", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    jar.clear(); // the self-fetch carries no cookie
    const RUN = "c1000000-0000-4000-8000-000000000001";
    const tickWith = async (proof: string | null, run = RUN) =>
      (await tick(req(`/api/dig/runs/${run}/tick`, { method: "POST", headers: proof ? { [WORKER_HEADER]: proof } : {} }), { params: Promise.resolve({ id: run }) })).status;
    expect(await tickWith(null)).toBe(401);
    expect(await tickWith(workerProof(LAPTOP, "dig-run:c1000000-0000-4000-8000-000000000002"))).toBe(401);
    expect(await tickWith(workerProof(PHONE, `dig-run:${RUN}`))).toBe(401);
    expect(await tickWith("forged")).toBe(401);
    expect(await tickWith(workerProof(LAPTOP, `dig-run:${RUN}`))).toBe(404); // through the binding: the run doesn't exist
    vi.stubEnv("ACCOUNTS", "0");
    expect(workerProof(LAPTOP, `dig-run:${RUN}`)).toBeNull();
  });

  it("guest ids are unchanged, with or without anyone's session", async () => {
    device(STRANGER);
    expect(await gigsAs(STRANGER)).toEqual({ status: 200, code: null, names: ["Stranger gig"] });
    await signIn("dj@example.com");
    expect(await gigsAs(STRANGER)).toEqual({ status: 200, code: null, names: ["Stranger gig"] });
  });

  it("after sign-out the id needs the session again", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    await signOut(req("/api/account", { method: "DELETE" }));
    expect(await gigsAs(LAPTOP)).toEqual(DENIED);
    await signIn("dj@example.com");
    expect((await gigsAs(LAPTOP)).status).toBe(200);
  });

  it("binds a claim made on another server instance once the cached 'unclaimed' expires", async () => {
    device(STRANGER);
    expect((await gigsAs(LAPTOP)).status).toBe(200); // cached: not claimed
    // Another instance claims it: straight in the database, this instance's cache doesn't know.
    await createMockSupabaseClient().rpc("claim_client_data", { p_user_id: mockUserId("dj@example.com"), p_client_id: LAPTOP, p_mode: "claim" });
    forgetClaimCache(); // stands in for the 15 s TTL running out
    expect(await gigsAs(LAPTOP)).toEqual(DENIED);
  });

  it("no binding with accounts off or without the accounts tables; a database error fails closed", async () => {
    await signIn("dj@example.com");
    await claimAs("claim");
    device(STRANGER);
    vi.stubEnv("ACCOUNTS", "0");
    expect((await gigsAs(LAPTOP)).status).toBe(200);
    vi.stubEnv("ACCOUNTS", "");
    forgetClaimCache();
    const mock = createMockSupabaseClient();
    const realFrom = mock.from.bind(mock);
    const missing = vi.spyOn(mock, "from").mockImplementation(((table: string) =>
      table === "client_claims"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: "42P01", message: 'relation "public.client_claims" does not exist' } }) }) }) }
        : realFrom(table)) as never);
    expect((await gigsAs(LAPTOP)).status).toBe(200);
    forgetClaimCache();
    missing.mockImplementation(((table: string) =>
      table === "client_claims"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: "08006", message: "connection failure" } }) }) }) }
        : realFrom(table)) as never);
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect((await gigsAs(LAPTOP)).status).toBe(503);
    missing.mockRestore();
  });
});
