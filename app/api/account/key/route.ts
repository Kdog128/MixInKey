import { NextRequest, NextResponse } from "next/server";
import { checkClaimKey, readClaimKey } from "@/lib/account/claim-key";
import { isClaimedVisitor } from "@/lib/account/visitor";
import { limitRoute } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase";
import { readVisitorClientId } from "@/lib/visitor-id";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * `POST` — registers this browser's claim key (`x-claim-key`) for its visitor
 * id (`x-client-id`), the first time the app runs there
 * (`lib/visitor-claim-key.ts`). The first key registered for an id stays:
 * the same key again answers `{ registered: true }`, another one 409 `{ code:
 * "claim_key_taken" }`. An id an account already claimed takes no key (its
 * data needs that account's session anyway): `{ registered: false, claimed:
 * true }`. Works whether or not accounts are on, so ids are registered before
 * a claim could happen. Reads the raw id on purpose, like the claim itself.
 */
export async function POST(request: NextRequest) {
  const clientId = readVisitorClientId(request);
  const key = readClaimKey(request);
  if (!clientId || !key) return NextResponse.json({ error: "Missing visitor id or claim key" }, { status: 400, headers: NO_STORE });
  const limited = limitRoute(request, "claimKey");
  if (limited) return limited;
  const db = createSupabaseServerClient();
  if (!db) return NextResponse.json({ error: "Claim keys need the database.", needs_update: true }, { status: 503, headers: NO_STORE });
  const claimed = await isClaimedVisitor(clientId);
  if (claimed) return NextResponse.json({ registered: false, claimed: true }, { headers: NO_STORE });
  const check = await checkClaimKey(db, clientId, key, { register: true });
  if (check.ok) return NextResponse.json({ registered: true }, { headers: NO_STORE });
  if (check.reason === "mismatch") {
    return NextResponse.json({ error: "Another browser registered this visitor id first.", code: "claim_key_taken" }, { status: 409, headers: NO_STORE });
  }
  const needsUpdate = check.reason === "needs_update";
  return NextResponse.json({ error: "message" in check ? check.message : "Couldn't register the claim key.", needs_update: needsUpdate }, { status: needsUpdate ? 503 : 502, headers: NO_STORE });
}
