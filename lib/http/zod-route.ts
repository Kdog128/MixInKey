/**
 * Input checks for the provider routes (`app/api/spotify/**`,
 * `app/api/deezer/**`, `app/api/tracks/**`): `parseJson(request, schema)`
 * answers the parsed body or a 400 `{ error }` naming the first problem
 * (`path: message`), like `parseJsonBody` in `lib/gigs/http.ts`, and
 * `SPOTIFY_ID` is the id shape those routes accept (Spotify's base62 ids and
 * the numeric iTunes ids the search fallback hands out).
 *
 * Key exports: `parseJson`, `badRequest`, `SPOTIFY_ID`.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

export const SPOTIFY_ID = z.string().trim().regex(/^[A-Za-z0-9]{1,64}$/, "a Spotify track id");

/** 400 `{ error: "path: message" }` for the first issue. */
export function badRequest(error: z.ZodError): Response {
  const issue = error.issues[0];
  const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  return NextResponse.json({ error: `${where}${issue?.message ?? "Invalid request"}` }, { status: 400 });
}

/** The JSON body parsed with `schema`, or the 400 to send (an unreadable body counts as missing). */
export async function parseJson<T extends z.ZodType>(request: Request, schema: T): Promise<{ data: z.infer<T> } | { response: Response }> {
  const result = schema.safeParse(await request.json().catch(() => undefined));
  return result.success ? { data: result.data } : { response: badRequest(result.error) };
}
