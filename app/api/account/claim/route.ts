import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifiedAccount } from "@/lib/account/session";
import { claimClientData } from "@/lib/account/store";
import { rememberClaim } from "@/lib/account/visitor";
import { accountsConfig } from "@/lib/account/supabase-auth";
import { createSupabaseServerClient } from "@/lib/supabase";
import { readVisitorClientId } from "@/lib/visitor-id";

const bodySchema = z.object({ mode: z.enum(["claim", "merge"]) });

/**
 * `POST { mode }` — claims this browser's visitor id (`x-client-id`) for the
 * signed-in account: `claim` links it (first claim) or answers `needs_merge`;
 * `merge` moves its rows into the account. The user comes from the session,
 * verified with Supabase; the claim runs in Postgres
 * (`claim_client_data`, serialised, idempotent). Answers the `ClaimResult`.
 * Once claimed, the id only works with this account's session on every other
 * route (`readVisitor`); this route keeps its own rule (another account's id
 * answers `taken`).
 */
export async function POST(request: NextRequest) {
  const config = accountsConfig();
  if (!config.enabled) return NextResponse.json({ error: "Accounts are off" }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "mode must be claim or merge" }, { status: 400 });
  const clientId = readVisitorClientId(request);
  if (!clientId) return NextResponse.json({ error: "Missing visitor id" }, { status: 400 });
  const account = await verifiedAccount(config);
  if (!account) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = createSupabaseServerClient();
  if (!db) return NextResponse.json({ error: "Accounts need the database update.", needs_update: true }, { status: 503 });
  const result = await claimClientData(db, account.user.id, clientId, parsed.data.mode);
  if (!result.ok) return NextResponse.json({ error: result.message, needs_update: result.reason === "needs_update" }, { status: result.reason === "needs_update" ? 503 : 502 });
  const { status } = result.value;
  // Binds the id to this account on this instance at once (lib/account/visitor.ts).
  if (status === "claimed" || status === "merged" || status === "already") rememberClaim(clientId, account.user.id);
  if (status === "taken") return NextResponse.json({ ...result.value, error: "This browser's data already belongs to another account." }, { status: 409 });
  return NextResponse.json(result.value);
}
