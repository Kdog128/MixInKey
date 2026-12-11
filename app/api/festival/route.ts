import { NextRequest, NextResponse } from "next/server";
import { withDigDb } from "@/lib/dig/http";
import { FESTIVAL_EXAMPLE } from "@/lib/festival/examples";
import { researchStatus } from "@/lib/festival/store";
import { isMockMode } from "@/lib/mock/env";
import { MOCK_FESTIVAL_EXAMPLE } from "@/lib/mock/festival";
import { readVisitor } from "@/lib/account/visitor";

/**
 * Festival Match's page setup: `{ research: { paused, code, reason }, example }`
 * — whether a festival page can be looked up right now (no Perplexity key,
 * a Dig cap hit, or the lookup ledger's migration missing pause it; pasting
 * always works) and the example lineup.
 */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  const example = isMockMode() ? MOCK_FESTIVAL_EXAMPLE : FESTIVAL_EXAMPLE;
  return withDigDb(async (db) => NextResponse.json({ research: await researchStatus(db, clientId), example }));
}
