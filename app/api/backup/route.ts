import { NextRequest, NextResponse } from "next/server";
import { backupDownload, limitOwner, withBackupDb } from "@/lib/backup/http";
import { exportBackup } from "@/lib/backup/store";
import { readVisitor } from "@/lib/account/visitor";

/** Everything the visitor has made, as a JSON file download (`lib/backup/format.ts`). */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const limited = limitOwner(clientId, "export");
  if (limited) return limited;
  return withBackupDb(async (db) => backupDownload(await exportBackup(db, clientId)));
}
