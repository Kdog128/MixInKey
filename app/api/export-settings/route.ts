import { NextRequest, NextResponse } from "next/server";
import { withDigDb } from "@/lib/dig/http";
import { getExportSettings, saveExportSettings } from "@/lib/dig/store";
import { DEFAULT_EXPORT_SETTINGS, exportSettingsSchema, readExportSettings } from "@/lib/export/settings";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

/**
 * The visitor's export settings (library folder, filename pattern, DJ name),
 * stored with their taste profile. Defaults without a client id or a saved
 * value; 503 `needs_migration` before the Dig tables exist (the export
 * dialog then keeps them in the browser only).
 */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ settings: DEFAULT_EXPORT_SETTINGS, saved: false });
  return withDigDb(async (db) => {
    const stored = await getExportSettings(db, clientId);
    return NextResponse.json({ settings: readExportSettings(stored), saved: stored != null && Object.keys(stored).length > 0 });
  });
}

export async function PUT(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, exportSettingsSchema.strict());
  if ("response" in parsed) return parsed.response;
  return withDigDb(async (db) => {
    await saveExportSettings(db, clientId, parsed.data);
    return NextResponse.json({ settings: parsed.data, saved: true });
  });
}
