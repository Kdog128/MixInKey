import { NextRequest, NextResponse } from "next/server";
import type { AccountStatus } from "@/lib/account/model";
import { clearAccountSession, verifiedAccount } from "@/lib/account/session";
import { checkClaimKey, readClaimKey } from "@/lib/account/claim-key";
import { loadClaimPreview } from "@/lib/account/store";
import { isClaimedVisitor, readVisitor } from "@/lib/account/visitor";
import { accountsConfig } from "@/lib/account/supabase-auth";
import { createSupabaseServerClient } from "@/lib/supabase";
import { readVisitorClientId } from "@/lib/visitor-id";

/**
 * `GET` — the account status for Settings: the `ACCOUNTS` flag, who's signed
 * in (verified with Supabase) and, for this browser's visitor id
 * (`x-client-id`), the claim preview (counts on both sides). `DELETE` — sign
 * out (the Supabase session and the cookie; the data stays with the account),
 * answering `keep_visitor`: whether this browser can stay on its visitor id
 * (true unless an account has claimed it — a guest who signed in without
 * claiming keeps their data; when the check fails it says true, because a
 * locked id offers "start fresh" while a dropped one is lost to the browser).
 * The preview reads the raw visitor id on purpose: it shows another
 * account's claim only as taken, which Settings explains. For an unclaimed
 * id it comes only with the id's claim key (`x-claim-key`), like the claim
 * itself, so an account that only learned a guest's id can't see what it
 * holds. `locked` says whether the
 * other routes refuse this id (`readVisitor`).
 */
export async function GET(request: NextRequest) {
  const config = accountsConfig();
  const status: AccountStatus = {
    enabled: config.enabled,
    missing: config.enabled ? config.missing : [],
    mock: config.enabled && config.mock,
    providers: config.enabled ? config.providers : [],
    user: null,
    needs_update: false,
    preview: null,
    locked: false,
  };
  const account = config.enabled ? await verifiedAccount(config) : null;
  if (config.enabled) status.locked = (await readVisitor(request)).denied?.status === 401;
  const clientId = readVisitorClientId(request);
  const db = account && clientId ? createSupabaseServerClient() : null;
  if (account) status.user = account.user;
  if (account && clientId && db) {
    const key = (await isClaimedVisitor(clientId)) === true ? ({ ok: true } as const) : await checkClaimKey(db, clientId, readClaimKey(request));
    const preview = key.ok ? await loadClaimPreview(db, account.user.id, clientId) : null;
    if (preview?.ok) status.preview = preview.value;
    else if (preview) status.needs_update = preview.reason === "needs_update";
    else status.needs_update = !key.ok && key.reason === "needs_update";
  } else if (account && clientId && !db) {
    status.needs_update = true;
  }
  return NextResponse.json(status, { headers: { "cache-control": "no-store" } });
}

export async function DELETE(request: NextRequest) {
  const config = accountsConfig();
  if (!config.enabled) return NextResponse.json({ error: "Accounts are off" }, { status: 404 });
  const account = await verifiedAccount(config);
  await clearAccountSession(config, account?.accessToken ?? null);
  const clientId = readVisitorClientId(request);
  const claimed = clientId ? await isClaimedVisitor(clientId) : null;
  return NextResponse.json({ signed_out: true, keep_visitor: claimed !== true });
}
