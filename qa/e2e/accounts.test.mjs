/**
 * Accounts (Phase 7b), end to end in mock mode (Supabase Auth mocked, the
 * claim emulated by the mock DB with the migration's rules):
 *
 * laptop: guest data + a gig → Settings → email sign-in link → the mock
 * "email" → signed in → preview of this browser's counts → Claim → confirm →
 * linked; claiming again (twice, through the API) is a no-op with the same
 * result. phone (a fresh browser): sign in with the same email → choose →
 * "Use my account's data here" → confirm → the laptop's gig is on /gigs →
 * sign out → back to the phone's own guest data. tablet: sign in → Merge →
 * its gig joins the account. A different visitor in guest mode never sees
 * the account's data and still has its own. Phase 8: a stranger replaying
 * the claimed id without the account's session is refused (401
 * account_required on every route), sees the toast, and Settings offers a
 * fresh guest id. `pnpm test:e2e` starts the app in mock mode (or uses
 * BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, VIEWPORTS } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();
const EMAIL = `dj-${RUN}@example.com`;

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

/** A browser that starts with `clientId` but, unlike the harness, lets the app switch it (accounts do). */
async function device(clientId) {
  const context = await browser.newContext({ ...VIEWPORTS.desktop, baseURL: BASE_URL, reducedMotion: "reduce" });
  await context.addInitScript((id) => {
    if (!localStorage.getItem("dj-companion-client-id")) localStorage.setItem("dj-companion-client-id", id);
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none; }";
      document.head.append(style);
    });
  }, clientId);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  return { context, page, errors };
}

/** A request as the app makes it: the browser's visitor id, and on account routes its claim key (`lib/visitor-claim-key.ts`). */
const api = (page, path, init) =>
  page.evaluate(
    async ({ path, init }) => {
      const id = localStorage.getItem("dj-companion-client-id");
      const key = path.startsWith("/api/account") ? localStorage.getItem(`mixinkey:claim-key:${id}`) : null;
      const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", "x-client-id": id, ...(key && { "x-claim-key": key }) } });
      return { status: res.status, body: await res.json() };
    },
    { path, init }
  );

const visitorId = (page) => page.evaluate(() => localStorage.getItem("dj-companion-client-id"));

async function signIn(page, email = EMAIL) {
  await page.goto("/settings");
  const card = page.getByTestId("account-card");
  await card.getByText("You’re in guest mode").waitFor();
  await card.getByLabel("Email").fill(email);
  await card.getByRole("button", { name: "Email me a sign-in link" }).click();
  await card.getByTestId("account-link-sent").waitFor();
  await card.getByTestId("account-mock-link").click();
  await page.waitForURL(/\/settings(\?account=signed_in)?$/);
  await card.getByTestId("account-signed-in").getByText(email).waitFor();
  return card;
}

const gigNames = async (page) => (await api(page, "/api/gigs")).body.gigs.map((g) => g.name);

test("sign in → claim with preview → a second device uses the account → merge from a third → guests unaffected; claims are idempotent", async () => {
  const laptopId = clientIdFor(`e2e-accounts-laptop:${RUN}`);
  const laptop = await device(laptopId);
  const phone = await device(clientIdFor(`e2e-accounts-phone:${RUN}`));
  const tablet = await device(clientIdFor(`e2e-accounts-tablet:${RUN}`));
  const guest = await device(clientIdFor(`e2e-accounts-guest:${RUN}`));
  try {
    // Laptop: guest data, then sign in and claim it.
    await laptop.page.goto("/settings");
    await laptop.page.waitForLoadState("networkidle");
    await api(laptop.page, "/api/gigs", { method: "POST", body: JSON.stringify({ name: `Account gig ${RUN}` }) });
    const card = await signIn(laptop.page);
    const preview = card.getByTestId("account-step-claim");
    await preview.getByTestId("account-preview").getByRole("rowheader", { name: /^gigs$/i }).waitFor();
    await preview.getByRole("button", { name: "Claim this browser’s data" }).click();
    const confirm = preview.getByTestId("account-confirm");
    await confirm.getByText("This is a one-time move").waitFor();
    await confirm.getByRole("button", { name: "Yes, claim it" }).click();
    await card.getByTestId("account-linked").waitFor();
    assert.equal(await visitorId(laptop.page), laptopId, "the first claim keeps the browser's id: it becomes the account's");

    // Double-claim is a no-op with the same result.
    const again = await api(laptop.page, "/api/account/claim", { method: "POST", body: JSON.stringify({ mode: "claim" }) });
    const thrice = await api(laptop.page, "/api/account/claim", { method: "POST", body: JSON.stringify({ mode: "merge" }) });
    assert.equal(again.body.status, "already");
    assert.deepEqual(thrice.body, again.body);
    assert.equal(again.body.canonical_client_id, laptopId);

    // Phone (fresh browser with its own guest data): switch to the account's data.
    await phone.page.goto("/settings");
    await phone.page.waitForLoadState("networkidle");
    const phoneId = await visitorId(phone.page);
    assert.ok(!(await gigNames(phone.page)).includes(`Account gig ${RUN}`));
    const phoneCard = await signIn(phone.page);
    const choose = phoneCard.getByTestId("account-step-choose");
    await choose.getByTestId("account-preview").getByText("Your account").waitFor();
    await choose.getByRole("button", { name: "Use my account’s data here" }).click();
    await choose.getByTestId("account-confirm").getByRole("button", { name: "Yes, switch" }).click();
    await phoneCard.getByTestId("account-linked").waitFor();
    assert.equal(await visitorId(phone.page), laptopId);
    await phone.page.goto("/gigs");
    await phone.page.getByText(`Account gig ${RUN}`).first().waitFor();

    // Signing out puts the phone back on its own guest data.
    await phone.page.goto("/settings");
    await phone.page.getByTestId("account-card").getByRole("button", { name: "Sign out" }).click();
    await phone.page.getByTestId("account-card").getByText("You’re in guest mode").waitFor();
    assert.equal(await visitorId(phone.page), phoneId);
    assert.ok(!(await gigNames(phone.page)).includes(`Account gig ${RUN}`));

    // Tablet: merge its guest gig into the account.
    await tablet.page.goto("/settings");
    await tablet.page.waitForLoadState("networkidle");
    await api(tablet.page, "/api/gigs", { method: "POST", body: JSON.stringify({ name: `Tablet gig ${RUN}` }) });
    const tabletCard = await signIn(tablet.page);
    const merge = tabletCard.getByTestId("account-step-choose");
    await merge.getByRole("button", { name: "Merge into my account" }).click();
    await merge.getByTestId("account-confirm").getByText("can’t be undone").waitFor();
    await merge.getByTestId("account-confirm").getByRole("button", { name: "Yes, merge" }).click();
    await tabletCard.getByTestId("account-linked").waitFor();
    assert.equal(await visitorId(tablet.page), laptopId);
    const names = await gigNames(laptop.page);
    assert.ok(names.includes(`Account gig ${RUN}`) && names.includes(`Tablet gig ${RUN}`), names.join(", "));

    // A different visitor, in guest mode: own data only, and the sign-in form.
    await guest.page.goto("/settings");
    await guest.page.waitForLoadState("networkidle");
    await guest.page.getByTestId("account-card").getByText("You’re in guest mode").waitFor();
    const guestNames = await gigNames(guest.page);
    assert.ok(guestNames.length > 0, "the guest still has its own (demo) gigs");
    assert.ok(!guestNames.includes(`Account gig ${RUN}`) && !guestNames.includes(`Tablet gig ${RUN}`));
    for (const { errors } of [laptop, phone, tablet, guest]) assert.deepEqual(errors, []);
    assert.equal((await api(guest.page, "/api/account/claim", { method: "POST", body: JSON.stringify({ mode: "claim" }) })).status, 401);
  } finally {
    await Promise.all([laptop, phone, tablet, guest].map(({ context }) => context.close()));
  }
});

test("a claimed id is bound to its account: a stranger replaying it gets nothing, a toast and a way back to guest mode (Phase 8)", async () => {
  const ownerId = clientIdFor(`e2e-accounts-bound:${RUN}`);
  const owner = await device(ownerId);
  const stranger = await device(ownerId); // same id in localStorage, no account cookie
  try {
    await owner.page.goto("/settings");
    await owner.page.waitForLoadState("networkidle");
    await api(owner.page, "/api/gigs", { method: "POST", body: JSON.stringify({ name: `Bound gig ${RUN}` }) });
    await signIn(owner.page, `bound-${RUN}@example.com`);
    assert.equal((await api(owner.page, "/api/account/claim", { method: "POST", body: JSON.stringify({ mode: "claim" }) })).body.status, "claimed");
    assert.ok((await gigNames(owner.page)).includes(`Bound gig ${RUN}`), "the owner, signed in, keeps using the id");

    // The stranger sends the same id without the session: refused everywhere, nothing leaks.
    await stranger.page.goto("/settings");
    const refused = await api(stranger.page, "/api/gigs");
    assert.equal(refused.status, 401);
    assert.equal(refused.body.code, "account_required");
    assert.equal(refused.body.gigs, undefined);
    for (const path of ["/api/setlists", "/api/favorites", "/api/taste", "/api/backup/token"]) {
      const res = await api(stranger.page, path);
      assert.equal(res.status, 401, `${path} refuses the claimed id`);
    }
    await stranger.page.goto("/gigs");
    await stranger.page.getByText("This browser’s data belongs to an account").first().waitFor(); // the toast (and its live-region copy)
    assert.equal(await stranger.page.getByText(`Bound gig ${RUN}`).count(), 0);

    // Settings says why and offers guest mode; that switches to a fresh, empty guest id.
    await stranger.page.goto("/settings");
    const locked = stranger.page.getByTestId("account-locked");
    await locked.waitFor();
    await locked.getByRole("button", { name: "Start fresh as a guest" }).click();
    await stranger.page.getByTestId("account-card").getByText("You’re in guest mode").waitFor();
    await stranger.page.waitForLoadState("networkidle");
    assert.notEqual(await visitorId(stranger.page), ownerId);
    assert.equal(await stranger.page.getByTestId("account-locked").count(), 0);
    const fresh = await api(stranger.page, "/api/gigs");
    assert.equal(fresh.status, 200);
    assert.ok(!fresh.body.gigs.some((g) => g.name === `Bound gig ${RUN}`));

    // The owner is untouched.
    assert.ok((await gigNames(owner.page)).includes(`Bound gig ${RUN}`));
    assert.deepEqual(owner.errors, []);
  } finally {
    await Promise.all([owner, stranger].map(({ context }) => context.close()));
  }
});

test("someone who learns a guest's visitor id can't claim it from their own browser (claim key, pr31-3)", async () => {
  const guestId = clientIdFor(`e2e-accounts-key:${RUN}`);
  const guest = await device(guestId);
  const thief = await device(guestId); // the same id in localStorage, but its own claim key
  try {
    await guest.page.goto("/settings");
    await guest.page.waitForLoadState("networkidle"); // the app shell has registered the guest's key
    await api(guest.page, "/api/gigs", { method: "POST", body: JSON.stringify({ name: `Keyed gig ${RUN}` }) });

    const card = await signIn(thief.page, `thief-${RUN}@example.com`);
    await thief.page.waitForLoadState("networkidle");
    assert.equal(await card.getByTestId("account-step-claim").count(), 0, "no claim offered, and no counts shown");
    for (const mode of ["claim", "merge"]) {
      const res = await api(thief.page, "/api/account/claim", { method: "POST", body: JSON.stringify({ mode }) });
      assert.equal(res.status, 403, mode);
      assert.equal(res.body.code, "claim_key");
    }

    // The guest's own browser still claims it.
    const ownCard = await signIn(guest.page, `keyed-${RUN}@example.com`);
    await ownCard.getByTestId("account-step-claim").getByTestId("account-preview").waitFor();
    assert.equal((await api(guest.page, "/api/account/claim", { method: "POST", body: JSON.stringify({ mode: "claim" }) })).body.status, "claimed");
    assert.ok((await gigNames(guest.page)).includes(`Keyed gig ${RUN}`));
    assert.deepEqual(guest.errors, []);
  } finally {
    await Promise.all([guest, thief].map(({ context }) => context.close()));
  }
});
