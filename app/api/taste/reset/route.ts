import { NextRequest, NextResponse } from "next/server";
import { TOASTS } from "@/lib/dig/copy";
import { withDigDb } from "@/lib/dig/http";
import { resetLearned } from "@/lib/dig/store";
import { tasteBody } from "@/lib/dig/taste";
import { readVisitor } from "@/lib/account/visitor";

/** Clears the learned signals (quiz answers stay); reactions from before no longer count. Toast "Learned signals cleared". */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  return withDigDb(async (db) =>
    NextResponse.json({ ...tasteBody(await resetLearned(db, clientId)), toast: TOASTS.learnedReset() })
  );
}
