import { NextRequest, NextResponse } from "next/server";
import { crowdRealtimeAvailable } from "@/lib/crowd/realtime-config";
import { sawScreen } from "@/lib/crowd/screens";
import { isCrowdToken, readCrowd } from "@/lib/crowd/store";
import { withGigsDb } from "@/lib/gigs/http";

interface RouteContext {
  params: Promise<{ token: string }>;
}

const gone = () =>
  NextResponse.json({ error: "This crowd link has expired or was turned off. Ask the DJ for the new one." }, { status: 404, headers: { "Cache-Control": "no-store" } });

const SCREEN = /^[A-Za-z0-9-]{8,64}$/;

/**
 * A crowd screen on another device polls this (no login; read-only):
 * `{ state, age_ms, ended, realtime }` for a live crowd token — the DJ
 * screen's latest crowd view, how long since its heartbeat, whether the set
 * ended, and whether to also listen on Supabase Realtime — else 404.
 * `?screen=<id>` lets the DJ screen count the screens watching.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  if (!isCrowdToken(token)) return gone();
  return withGigsDb(async (db) => {
    const crowd = await readCrowd(db, token);
    if (!crowd) return gone();
    const screen = request.nextUrl.searchParams.get("screen");
    if (screen && SCREEN.test(screen)) sawScreen(crowd.sessionId, screen);
    return NextResponse.json(
      { state: crowd.state, age_ms: crowd.ageMs, ended: crowd.ended, realtime: crowdRealtimeAvailable() },
      { headers: { "Cache-Control": "no-store" } }
    );
  });
}
