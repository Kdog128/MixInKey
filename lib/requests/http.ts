/**
 * Route plumbing for the guest pages' public routes (`app/api/guest/**`):
 * the guest's identity from the request (IP from the proxy headers, the
 * page's random device id from `x-guest-device`, both only ever hashed), and
 * `withGuestDb`, which answers a `GuestError` with its status (`Retry-After`
 * on 429) and everything else like the gig routes. No caching anywhere.
 *
 * Key exports: `withGuestDb`, `guestFrom`, `GUEST_DEVICE_HEADER`.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withGigsDb } from "@/lib/gigs/http";
import { GuestError, guestIdentity, type GuestIdentity } from "@/lib/requests/store";

export const GUEST_DEVICE_HEADER = "x-guest-device";

const DEVICE = /^[A-Za-z0-9-]{8,64}$/;

export function guestFrom(request: NextRequest, token: string): GuestIdentity {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip")?.trim() || "local";
  const device = request.headers.get(GUEST_DEVICE_HEADER);
  return guestIdentity(token, ip, device && DEVICE.test(device) ? device : null);
}

const NO_STORE = { "Cache-Control": "no-store" };

export function withGuestDb(handler: (db: SupabaseClient) => Promise<Response>): Promise<Response> {
  return withGigsDb(async (db) => {
    try {
      const response = await handler(db);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (err) {
      if (!(err instanceof GuestError)) throw err;
      const headers: Record<string, string> = { ...NO_STORE, ...(err.retryAfterMs != null && { "Retry-After": String(Math.ceil(err.retryAfterMs / 1000)) }) };
      return NextResponse.json({ error: err.message, ...(err.retryAfterMs != null && { retry_after_ms: err.retryAfterMs }) }, { status: err.status, headers });
    }
  });
}
