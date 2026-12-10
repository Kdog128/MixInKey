import { after, NextRequest, NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/gigs/http";
import { findMashups } from "@/lib/mashups/find";
import { findSchema } from "@/lib/mashups/model";
import { getMashupProviders } from "@/lib/mashups/providers";
import { getUserAccessToken } from "@/lib/spotify-session";

export const maxDuration = 60;

/** The other half of a mashup for the picked track: vocals for an instrumental, or the reverse. */
export async function POST(request: NextRequest) {
  const parsed = await parseJsonBody(request, findSchema);
  if ("response" in parsed) return parsed.response;
  try {
    const userToken = await getUserAccessToken().catch(() => null);
    // The engine's DJ-set and Beatport research runs after the response, as on What's Next.
    return NextResponse.json(await findMashups(parsed.data, { providers: getMashupProviders(), userToken, defer: (task) => after(task) }));
  } catch (err) {
    console.error("[mashups] find failed:", err);
    return NextResponse.json({ error: "Couldn't search for mashups right now" }, { status: 500 });
  }
}
