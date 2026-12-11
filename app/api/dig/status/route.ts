import { NextRequest, NextResponse } from "next/server";
import { digStatus } from "@/lib/dig/caps";
import { DIG_ERRORS } from "@/lib/dig/copy";
import { hasPerplexityKey, perplexityModel } from "@/lib/dig/perplexity";
import { DigError } from "@/lib/dig/store";
import { withDigDb } from "@/lib/dig/http";
import { readVisitor } from "@/lib/account/visitor";

/**
 * Research availability for the visitor: `{ ai, paused, code, reason,
 * remaining: { visitor, global }, limits, resets_at, model }` (`lib/dig/caps.ts`).
 * Before the Dig migration: `paused: true`, `code: "needs_migration"`.
 */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  return withDigDb(async (db) => {
    try {
      return NextResponse.json(await digStatus(db, clientId));
    } catch (err) {
      if (!(err instanceof DigError) || err.code !== "needs_migration") throw err;
      return NextResponse.json({
        ai: hasPerplexityKey(),
        paused: true,
        code: "needs_migration",
        reason: DIG_ERRORS.needs_migration.message,
        remaining: { visitor: 0, global: 0 },
        limits: null,
        resets_at: null,
        model: perplexityModel(),
      });
    }
  });
}
