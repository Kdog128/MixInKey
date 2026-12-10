import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runSeed, scoreEngine } from "@/lib/recs/lab/run";
import { GoldenStoreError, listRatings, listRuns, listSeeds, saveRating, saveRun } from "@/lib/recs/lab/store";
import { isMockMode } from "@/lib/recs/mock/providers";
import { trackKey } from "@/lib/recs/normalize";
import { getProviders } from "@/lib/recs/providers";

/**
 * The recs lab (`/recs-lab`): golden seeds, the engine's picks for each, the
 * owner's 👍/👎, and the golden-set score. Needs `x-recs-lab-token` matching
 * `RECS_LAB_TOKEN` (not in mock mode).
 */

export const maxDuration = 300;

const engineVersion = () => process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? (isMockMode() ? "mock" : "local");
const sha = (value: string) => createHash("sha256").update(value).digest();

function denied(request: NextRequest): NextResponse | null {
  if (isMockMode()) return null;
  const expected = process.env.RECS_LAB_TOKEN?.trim();
  if (!expected) return NextResponse.json({ error: "The recs lab is off: set RECS_LAB_TOKEN." }, { status: 503 });
  const given = request.headers.get("x-recs-lab-token")?.trim() ?? "";
  return given && timingSafeEqual(sha(given), sha(expected)) ? null : NextResponse.json({ error: "Lab key needed." }, { status: 401 });
}

/** The database couldn't read or save something: say so (502), so the lab never shows or scores stand-in data. */
async function storeErrors(handle: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await handle();
  } catch (err) {
    if (err instanceof GoldenStoreError) return NextResponse.json({ error: err.message }, { status: 502 });
    throw err;
  }
}

export function GET(request: NextRequest) {
  return storeErrors(async () => {
    const refused = denied(request);
    if (refused) return refused;
    const [seeds, ratings, runs] = await Promise.all([listSeeds(), listRatings(), listRuns()]);
    return NextResponse.json({ seeds, ratings, runs, engine: engineVersion() });
  });
}

const text = z.string().trim().min(1).max(300);
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run"), seed_id: text }),
  z.object({
    action: z.literal("rate"),
    seed_id: text,
    pick: z.object({ spotify_id: text.nullish(), name: text, artist: text }),
    rating: z.union([z.literal(1), z.literal(-1), z.literal(0)]),
  }),
  z.object({ action: z.literal("score") }),
]);

export function POST(request: NextRequest) {
  return storeErrors(() => act(request));
}

async function act(request: NextRequest) {
  const refused = denied(request);
  if (refused) return refused;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Unknown lab action." }, { status: 400 });
  const body = parsed.data;
  const seeds = await listSeeds();

  if (body.action === "run") {
    const seed = seeds.find((s) => s.id === body.seed_id);
    if (!seed) return NextResponse.json({ error: "No such seed." }, { status: 404 });
    return NextResponse.json(await runSeed(seed, getProviders()));
  }

  if (body.action === "rate") {
    if (!seeds.some((s) => s.id === body.seed_id)) return NextResponse.json({ error: "No such seed." }, { status: 404 });
    await saveRating({
      seed_id: body.seed_id,
      pick_key: trackKey(body.pick.name, body.pick.artist),
      pick_spotify_id: body.pick.spotify_id ?? null,
      pick_name: body.pick.name,
      pick_artist: body.pick.artist,
      rating: body.rating,
    });
    return NextResponse.json({ ok: true });
  }

  // Only rated seeds affect the score, so only they are run.
  const ratings = await listRatings();
  const rated = seeds.filter((s) => ratings.some((r) => r.seed_id === s.id));
  const { score } = await scoreEngine(rated, ratings, getProviders());
  const run = await saveRun(engineVersion(), score);
  return NextResponse.json({ score, run });
}
