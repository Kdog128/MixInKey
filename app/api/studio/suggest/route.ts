import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { isMockMode } from "@/lib/mock/env";
import {
  AssistInputSchema,
  SUGGESTIONS_JSON_SCHEMA,
  ruleBasedSuggestions,
  validateSuggestions,
  type AssistInput,
  type AssistResponse,
} from "@/lib/studio/assist";
import { int } from "@/lib/recs/ai/config";
import { hashKey, takeDailyRun } from "@/lib/recs/ai/usage";
import { readVisitorClientId } from "@/lib/visitor-id";

/**
 * Studio AI assist. Receives song structure only (sections, bars, BPM, key),
 * never audio. Claude when ANTHROPIC_API_KEY is set; rule-based suggestions
 * in mock mode, without a key, over the daily caps, or if Claude fails.
 *
 * Daily caps (`STUDIO_ASSIST_DAILY_LIMIT` per visitor, default 20;
 * `STUDIO_ASSIST_GLOBAL_DAILY_LIMIT` for the site, default 500) are counted on
 * the shared `recs_ai_usage` counter, so they hold across serverless
 * instances; on Vercel without that table Claude stays off (`takeDailyRun`).
 */

/** Visitor ids are self-minted, so the site-wide cap is the real bound; the per-visitor one stops a runaway tab. */
async function take(request: Request): Promise<boolean> {
  const visitor = readVisitorClientId(request) ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon";
  return (
    (await takeDailyRun(`studio-assist:${hashKey(visitor)}`, int(process.env.STUDIO_ASSIST_DAILY_LIMIT, 20), { paid: true })) &&
    (await takeDailyRun("studio-assist", int(process.env.STUDIO_ASSIST_GLOBAL_DAILY_LIMIT, 500), { paid: true }))
  );
}

const SYSTEM = `You help a house / UK garage / Afro house DJ prepare mashups and extended edits of tracks they own.
You get two tracks' structure as JSON: BPM, Camelot key, bar count and sections (0-based start bar, length in bars, whether drums and vocals play).
Track A gives the vocal; track B gives the instrumental (the Studio tempo- and key-matches A's vocal to B).
Suggest up to 4 ideas, best first:
- "pair": which bars of A's vocal (vocalStart, bars) to land on which bar of B (landing). Prefer vocal sections, phrase-aligned to 4/8/16 bars, landing on the start of B's drop or build.
- "edit": a DJ-friendly re-edit of track "a" or "b": "extend-intro" / "extend-outro" (editBars), "drum-intro" (editBars, editFrom = a bar where drums play), or "cut" (editFrom..editTo, end exclusive) to shorten a long breakdown.
Use only bars that exist. In titles and reasons, number bars from 1 for people. Keep reasons to one sentence a DJ would say. Set unused fields to null.`;

async function askClaude(input: AssistInput): Promise<AssistResponse["suggestions"]> {
  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SUGGESTIONS_JSON_SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: JSON.stringify(input) }],
  });
  if (response.stop_reason === "refusal") return [];
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  return validateSuggestions(JSON.parse(text), input);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = AssistInputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid track structure" }, { status: 400 });
  const input = parsed.data;
  const rules = (note?: string): AssistResponse => ({ source: "rules", suggestions: ruleBasedSuggestions(input), note });

  if (isMockMode() || !process.env.ANTHROPIC_API_KEY) return NextResponse.json(rules());
  if (!(await take(request))) return NextResponse.json(rules("AI suggestions are paused for today. Here are rule-based ones."));

  try {
    const suggestions = await askClaude(input);
    if (suggestions.length === 0) return NextResponse.json(rules("Claude had no usable ideas for this pair."));
    return NextResponse.json({ source: "claude", suggestions } satisfies AssistResponse);
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return NextResponse.json(rules("Claude is busy. Here are rule-based ideas."));
    if (error instanceof Anthropic.APIError) console.warn("[studio/suggest] Claude error", error.status);
    else console.warn("[studio/suggest] failed", error instanceof Error ? error.message : error);
    return NextResponse.json(rules("Claude couldn't answer. Here are rule-based ideas."));
  }
}
