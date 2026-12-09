import { NextRequest, NextResponse } from "next/server";
import { backupDownload, limitPull, withBackupDb } from "@/lib/backup/http";
import { exportBackup, resolveBackupToken } from "@/lib/backup/store";
import { isShareToken } from "@/lib/share-tokens";

interface RouteContext {
  params: Promise<{ token: string }>;
}

const gone = () =>
  NextResponse.json(
    { error: "This backup link was turned off or replaced. Make a new one under Settings → Backup & restore." },
    { status: 404, headers: { "Cache-Control": "no-store" } }
  );

/**
 * The backup behind a backup link (no visitor id needed: the link is the
 * key), for another device or a scheduled job. Read-only; rate-limited per
 * IP and per link before the token is even looked up.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  const limited = limitPull(request, token);
  if (limited) return limited;
  if (!isShareToken(token)) return gone();
  return withBackupDb(async (db) => {
    const clientId = await resolveBackupToken(db, token);
    return clientId ? backupDownload(await exportBackup(db, clientId)) : gone();
  });
}
