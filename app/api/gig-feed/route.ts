import { NextRequest, NextResponse } from "next/server";
import { feedSettingsSchema } from "@/lib/gig-feed/model";
import { deleteFeed, getFeed, saveFeed } from "@/lib/gig-feed/store";
import { parseJsonBody, withGigsDb } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

const noVisitor = () => NextResponse.json({ error: "Missing client_id" }, { status: 400 });

/** The visitor's public gigs feed (`feed: null` when it's off) and the gigs on it. */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return noVisitor();
  return withGigsDb(async (db) => NextResponse.json(await getFeed(db, clientId, request.nextUrl.origin)));
}

/** Turns the feed on or renames it; `new_link: true` replaces its URLs. */
export async function PUT(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return noVisitor();
  const parsed = await parseJsonBody(request, feedSettingsSchema);
  if ("response" in parsed) return parsed.response;
  return withGigsDb(async (db) => NextResponse.json({ feed: await saveFeed(db, clientId, parsed.data, request.nextUrl.origin) }));
}

/** Turns the feed off; its URLs stop working. */
export async function DELETE(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return noVisitor();
  return withGigsDb(async (db) => {
    await deleteFeed(db, clientId);
    return NextResponse.json({ deleted: true });
  });
}
