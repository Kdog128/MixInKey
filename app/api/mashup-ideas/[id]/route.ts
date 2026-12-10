import { NextRequest, NextResponse } from "next/server";
import { isGigId, withGigsDb } from "@/lib/gigs/http";
import { deleteIdea } from "@/lib/mashups/store";
import { readVisitorClientId } from "@/lib/visitor-id";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const clientId = readVisitorClientId(request);
  if (!clientId || !isGigId(id)) return NextResponse.json({ error: "Idea not found" }, { status: 404 });
  return withGigsDb(async (db) => {
    await deleteIdea(db, clientId, id);
    return NextResponse.json({ id });
  });
}
