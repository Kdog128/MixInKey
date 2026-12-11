import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TOASTS } from "@/lib/dig/copy";
import { withDigDb } from "@/lib/dig/http";
import { getTaste, saveTaste } from "@/lib/dig/store";
import { emptyLearned, isQuizComplete, quizAnswersSchema, tasteBody } from "@/lib/dig/taste";
import { parseJsonBody } from "@/lib/gigs/http";
import { readVisitor } from "@/lib/account/visitor";

/** The visitor's taste profile (empty, not an error, without a client id). */
export async function GET(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json(tasteBody({ answers: {}, learned: emptyLearned(), quiz_completed_at: null }));
  return withDigDb(async (db) => NextResponse.json(tasteBody(await getTaste(db, clientId))));
}

const bodySchema = z.object({ answers: quizAnswersSchema }).strict();

/** Saves quiz answers (a retake replaces them all); `toast` once all ten are in. */
export async function PUT(request: NextRequest) {
  const { clientId, denied } = await readVisitor(request);
  if (denied) return denied;
  if (!clientId) return NextResponse.json({ error: "Missing client_id" }, { status: 400 });
  const parsed = await parseJsonBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const { answers } = parsed.data;
  const complete = isQuizComplete(answers);
  return withDigDb(async (db) => {
    const profile = await saveTaste(db, clientId, { answers, quiz_completed_at: complete ? new Date().toISOString() : null });
    return NextResponse.json({ ...tasteBody(profile), toast: complete ? TOASTS.quizSaved() : null });
  });
}
