import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseMusicalKeyString } from "@/lib/camelot";
import { cachedAgentPicks, agentRecommend } from "@/lib/recs/agent/run";
import { getProviders } from "@/lib/recs/providers";
import { readVisitorClientId } from "@/lib/visitor-id";

/**
 * AI picks for What's Next: the Claude agent (`lib/recs/agent`) behind its
 * daily caps and cache. `cached_only: true` returns cached picks for the same
 * seed and context, or nothing, without spending a run.
 */

export const maxDuration = 60;

const text = (max: number) => z.string().trim().min(1).max(max);
const track = { spotify_id: text(64), name: text(300), artist: text(300) };

const requestSchema = z.object({
  seeds: z
    .array(z.object({ ...track, camelot: text(12), bpm: z.number().positive().max(300) }))
    .min(1)
    .max(5),
  paired_with: z
    .object({ spotify_id: text(64), name: text(300).optional(), artist: text(300).optional(), album: z.string().max(300).nullish() })
    .nullish(),
  context: z
    .object({
      set_so_far: z
        .array(z.object({ name: text(300), artist: text(300), camelot: text(12).optional(), bpm: z.number().optional() }))
        .max(40)
        .optional(),
      energy: z.enum(["up", "down", "steady"]).optional(),
      popularity: z.number().min(0).max(100).optional(),
      taste: z.array(text(80)).max(20).optional(),
    })
    .optional(),
  count: z.number().int().min(1).max(5).default(3),
  exclude: z.array(text(64)).max(50).optional(),
  cached_only: z.boolean().optional(),
});

/** Caps count per client IP where the platform provides it (a client id alone is easy to rotate). */
function visitorKey(request: NextRequest): string {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return ip ? `ip:${ip}` : `client:${readVisitorClientId(request) ?? "anonymous"}`;
}

export async function POST(request: NextRequest) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Send seeds with spotify_id, name, artist, camelot and bpm." }, { status: 400 });
  }
  const { cached_only: cachedOnly, ...agentRequest } = parsed.data;
  // A key grading can't parse would fail the run after it's paid for: refuse it first.
  const badKey = agentRequest.seeds.find((s) => !parseMusicalKeyString(s.camelot));
  if (badKey) {
    return NextResponse.json({ error: `Invalid Camelot key: ${badKey.camelot}` }, { status: 400 });
  }

  if (cachedOnly) {
    return NextResponse.json((await cachedAgentPicks(agentRequest)) ?? { status: "ok", picks: [], cached: false });
  }
  const outcome = await agentRecommend(agentRequest, {
    visitorKey: visitorKey(request),
    providers: getProviders(),
    defer: (task) => after(task),
  });
  console.log("[recs/agent] Run:", {
    status: outcome.status,
    picks: outcome.picks.length,
    dropped: outcome.dropped.length,
    tool_calls: outcome.tool_calls,
    tokens: outcome.tokens,
    cached: outcome.cached ?? false,
  });
  return NextResponse.json(outcome);
}
