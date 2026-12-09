import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withBackupDb } from "@/lib/backup/http";
import { backupToken, currentBackupToken, revokeBackupToken } from "@/lib/backup/store";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";
import { limitRoute } from "@/lib/rate-limit";

/**
 * The visitor's backup link (a read-only `backup` share token): GET the
 * current one (`{ token }`, null when off), POST to make one (`{ rotate:
 * true }` replaces it, so the old link stops working), DELETE to turn it off.
 */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  return withBackupDb(async (db) => NextResponse.json({ token: await currentBackupToken(db, clientId) }));
}

const postSchema = z.object({ rotate: z.boolean().optional() });

export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, postSchema);
  if ("response" in parsed) return parsed.response;
  const limited = limitRoute(request, "backupToken");
  if (limited) return limited;
  return withBackupDb(async (db) => NextResponse.json({ token: await backupToken(db, clientId, parsed.data.rotate === true) }));
}

export async function DELETE(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const limited = limitRoute(request, "backupToken");
  if (limited) return limited;
  return withBackupDb(async (db) => {
    await revokeBackupToken(db, clientId);
    return NextResponse.json({ token: null });
  });
}
