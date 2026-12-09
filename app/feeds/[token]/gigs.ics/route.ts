import type { NextRequest } from "next/server";
import { serveGigFeed } from "@/lib/gig-feed/serve";

/** The public gigs feed as a calendar to subscribe to (`docs/DJ_SITE_SYNC.md`). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  return serveGigFeed(request, (await params).token, "ics");
}
