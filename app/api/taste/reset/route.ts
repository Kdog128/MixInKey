import { NextRequest, NextResponse } from "next/server";
import { TOASTS } from "@/lib/dig/copy";
import { withDigDb } from "@/lib/dig/http";
import { saveTaste } from "@/lib/dig/store";
import { emptyLearned, tasteBody } from "@/lib/dig/taste";
import { readVisitor } from "@/lib/account/visitor";

/** Clears the learned signals (quiz answers stay). Toast "Learned signals cleared". */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  return withDigDb(async (db) =>
    // reset_at: reactions before now no longer count when a thaw works scores out again.
    NextResponse.json({ ...tasteBody(await saveTaste(db, clientId, { learned: { ...emptyLearned(), reset_at: new Date().toISOString() } })), toast: TOASTS.learnedReset() })
  );
}
