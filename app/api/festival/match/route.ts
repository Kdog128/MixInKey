import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withDigDb } from "@/lib/dig/http";
import { FESTIVAL_ERRORS, FestivalError } from "@/lib/festival/copy";
import { MAX_LINEUP_CHARS, parseLineup, type Lineup } from "@/lib/festival/lineup";
import { festivalMatch } from "@/lib/festival/match";
import { checkFestivalUrl, MAX_URL_LENGTH } from "@/lib/festival/research";
import { artistFacts, factNames, loadFestivalTaste, lookupFestival } from "@/lib/festival/store";
import type { MatchResponse } from "@/lib/festival/client";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";
import { limitRoute } from "@/lib/rate-limit";

/** A festival lookup waits on one Perplexity search (≤ 50 s) and Last.fm. */
export const maxDuration = 60;

const bodySchema = z
  .object({
    lineup: z.string().max(MAX_LINEUP_CHARS, `Paste at most ${MAX_LINEUP_CHARS.toLocaleString("en-US")} characters.`).optional(),
    url: z.string().max(MAX_URL_LENGTH, "That address is too long.").optional(),
  })
  .strict()
  .refine((body) => (body.lineup === undefined) !== (body.url === undefined), "Send a lineup or a festival page address.");

/**
 * Festival Match: `{ lineup }` (pasted text) or `{ url }` (a festival page,
 * researched through Perplexity within the Dig caps) → `MatchResponse`
 * (`lib/festival/client.ts`): must-see / maybe / skip with reasons and
 * confidence, scored against the visitor's taste, sets, lists and favorites
 * and Last.fm's similar artists. Errors: `{ error, code, paused }` with the
 * status in `FESTIVAL_ERRORS`.
 */
export async function POST(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const { lineup: text, url } = parsed.data;
  const limited = limitRoute(request, "festival");
  if (limited) return limited;

  return withDigDb(async (db) => {
    try {
      let lineup: Lineup;
      let festival: MatchResponse["festival"] = null;
      if (url !== undefined) {
        const check = checkFestivalUrl(url);
        if (!check.ok) throw new FestivalError("bad_url", check.error);
        const { page, cached } = await lookupFestival(db, clientId, check);
        lineup = { acts: page.acts, truncated: page.truncated };
        festival = { name: page.name, dates: page.dates, location: page.location, url: check.url, cached, notes: page.notes, sources: page.sources };
      } else {
        lineup = parseLineup(text ?? "");
      }
      if (lineup.acts.length === 0) throw new FestivalError("empty_lineup");

      const [taste, { facts, lastfm }] = await Promise.all([loadFestivalTaste(db, clientId), artistFacts(factNames(lineup.acts))]);
      const { match, basis } = festivalMatch(lineup.acts, taste, facts, { lastfm });
      const body: MatchResponse = {
        source: url !== undefined ? "url" : "paste",
        festival,
        lineup: { acts: lineup.acts.length, truncated: lineup.truncated },
        match,
        basis,
        lastfm: { used: lastfm, looked_up: facts.size },
      };
      return NextResponse.json(body);
    } catch (err) {
      if (!(err instanceof FestivalError)) throw err;
      const { status, paused } = FESTIVAL_ERRORS[err.code];
      return NextResponse.json({ error: err.message, code: err.code, paused }, { status });
    }
  });
}
