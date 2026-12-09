import { NextRequest, NextResponse } from "next/server";
import { limitOwner, readRestoreBody, withBackupDb } from "@/lib/backup/http";
import { restoreBackup } from "@/lib/backup/store";
import { readVisitor } from "@/lib/account/visitor";

/**
 * Restores a backup into the caller's data: `{ mode: "merge" | "replace",
 * backup }` (JSON, or gzipped with `x-backup-encoding: gzip`) →
 * `{ mode, tables: { <table>: { added, skipped } }, missing }`. Rows only
 * ever land under the caller's client_id (`lib/backup/plan.ts`).
 */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const limited = limitOwner(clientId, "restore");
  if (limited) return limited;
  const body = await readRestoreBody(request);
  if ("response" in body) return body.response;
  return withBackupDb(async (db) => NextResponse.json(await restoreBackup(db, clientId, body.backup, body.mode)));
}
