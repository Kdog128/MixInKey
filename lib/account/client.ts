/**
 * Accounts in the browser: the status hook for Settings, sign-in, the claim,
 * and switching this browser between the account's visitor id and a guest id.
 *
 * Switching ids: after a claim or merge, or when the DJ chooses to use the
 * account's data on this device, the browser's visitor id becomes the
 * account's canonical id (`setVisitorClientId`) and the page reloads, so
 * every request carries it. The claim and its preview carry this browser's
 * claim key too (`lib/visitor-claim-key.ts`). Adopting remembers the device's own guest id
 * (`GUEST_ID_KEY`); signing out goes back to it — or to a fresh, empty guest
 * id when the device's data now lives in the account.
 *
 * Used by `components/settings/account-card.tsx`. Key exports:
 * `useAccountStatus`, `sendSignInLink`, `providerSignInUrl`, `claimData`,
 * `switchToAccount`, `signOut`, `visitorAfterSignOut`, `takeAccountReturn`,
 * `AccountApiError`.
 */
import { useCallback, useEffect, useState } from "react";
import { ACCOUNT_RETURN_PARAM, accountReturnMessage, type AccountStatus, type ClaimMode, type ClaimResult } from "@/lib/account/model";
import { claimKeyHeaders, registerClaimKey } from "@/lib/visitor-claim-key";
import { getVisitorClientId, setVisitorClientId, visitorFetch } from "@/lib/visitor-id";

/** The guest id this browser used before it adopted an account's id. */
const GUEST_ID_KEY = "mixinkey:guest-client-id";

export class AccountApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly needsUpdate = false
  ) {
    super(message);
  }
}

/** An account route, with this browser's claim key (`lib/visitor-claim-key.ts`) registered first: the claim and its preview need it. */
async function call<T>(input: string, init?: RequestInit): Promise<T> {
  await registerClaimKey();
  const res = await visitorFetch(input, { cache: "no-store", ...init, headers: claimKeyHeaders({ "content-type": "application/json", ...Object.fromEntries(new Headers(init?.headers)) }) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; needs_update?: boolean };
  if (!res.ok) throw new AccountApiError(body.error ?? `Request failed (${res.status})`, res.status, Boolean(body.needs_update));
  return body;
}

/** The account status (null while loading or when the server didn't answer) and a reload. */
const loadStatus = async () => ({ status: await call<AccountStatus>("/api/account").catch(() => null), clientId: getVisitorClientId() });

export function useAccountStatus(): { status: AccountStatus | null; clientId: string; reload: () => Promise<void> } {
  const [state, setState] = useState<{ status: AccountStatus | null; clientId: string }>({ status: null, clientId: "" });
  useEffect(() => {
    let live = true;
    void loadStatus().then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, []);
  const reload = useCallback(async () => setState(await loadStatus()), []);
  return { ...state, reload };
}

export const sendSignInLink = (email: string) =>
  call<{ sent: true; mock_link: string | null }>("/api/auth/account", { method: "POST", body: JSON.stringify({ email, return_to: "/settings" }) });

export const providerSignInUrl = (provider: string) => `/api/auth/account?${new URLSearchParams({ provider, return_to: "/settings" })}`;

export const claimData = (mode: ClaimMode) => call<ClaimResult>("/api/account/claim", { method: "POST", body: JSON.stringify({ mode }) });

/** Uses the account's data on this device: switches to its id (remembering this device's guest id unless it was merged) and reloads. */
export function switchToAccount(canonical: string, { rememberGuest }: { rememberGuest: boolean }): void {
  const previous = setVisitorClientId(canonical);
  try {
    if (rememberGuest && previous !== canonical) localStorage.setItem(GUEST_ID_KEY, previous);
    else localStorage.removeItem(GUEST_ID_KEY);
  } catch {
    // Storage blocked: sign-out will start a fresh guest id.
  }
  window.location.reload();
}

/**
 * The visitor id a browser goes back to on sign-out: the guest id it saved
 * when it adopted the account's data, else its current id when that's still
 * an unclaimed guest (signed in, never claimed), else null (a fresh one).
 */
export function visitorAfterSignOut(saved: string | null, current: string, keepCurrent: boolean): string | null {
  return saved ?? (keepCurrent ? current : null);
}

/** Signs out here and goes back to this device's own guest data (or a fresh guest id), then reloads. */
export async function signOut(): Promise<void> {
  const { keep_visitor } = await call<{ signed_out: true; keep_visitor?: boolean }>("/api/account", { method: "DELETE" });
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(GUEST_ID_KEY);
    localStorage.removeItem(GUEST_ID_KEY);
  } catch {
    // Storage blocked: nothing saved.
  }
  setVisitorClientId(visitorAfterSignOut(saved, getVisitorClientId(), keep_visitor !== false));
  window.location.reload();
}

/** The sign-in callback's `?account=` outcome as a toast (removed from the URL), or null. */
export function takeAccountReturn() {
  const url = new URL(window.location.href);
  const message = accountReturnMessage(url.searchParams.get(ACCOUNT_RETURN_PARAM));
  if (!url.searchParams.has(ACCOUNT_RETURN_PARAM)) return null;
  url.searchParams.delete(ACCOUNT_RETURN_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  return message;
}
