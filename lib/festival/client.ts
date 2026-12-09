/**
 * Festival Match in the browser: the page's setup and the match call, with
 * the response types. Calls carry the visitor id (`visitorFetch`).
 *
 * Used by `components/festival/`. Key exports: `fetchFestivalSetup`,
 * `matchFestival`, `FestivalSetup`, `MatchResponse`, `MatchInput`,
 * `FestivalRequestError`.
 */
import type { FestivalErrorCode, ResearchStatus } from "@/lib/festival/copy";
import type { FestivalMatch, MatchBasis } from "@/lib/festival/match";
import { visitorFetch } from "@/lib/visitor-id";

export interface FestivalSetup {
  research: ResearchStatus;
  example: string;
}

export interface MatchResponse {
  source: "paste" | "url";
  /** The festival page's details (URL lookups only). */
  festival: {
    name: string | null;
    dates: string | null;
    location: string | null;
    url: string;
    /** Answered from an earlier lookup of the same page (no research spent). */
    cached: boolean;
    notes: string | null;
    sources: string[];
  } | null;
  lineup: { acts: number; truncated: number };
  match: FestivalMatch;
  basis: MatchBasis;
  /** Whether Last.fm was asked, and how many artists it was asked about. */
  lastfm: { used: boolean; looked_up: number };
}

export type MatchInput = { lineup: string } | { url: string };

export class FestivalRequestError extends Error {
  constructor(
    message: string,
    readonly code: FestivalErrorCode | null,
    readonly paused: boolean
  ) {
    super(message);
    this.name = "FestivalRequestError";
  }
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new FestivalRequestError(
      typeof body?.error === "string" ? body.error : "Festival Match hit an unexpected error. Try again.",
      typeof body?.code === "string" ? (body.code as FestivalErrorCode) : null,
      body?.paused === true
    );
  }
  return body as T;
}

export async function fetchFestivalSetup(): Promise<FestivalSetup> {
  return json(await visitorFetch("/api/festival", { cache: "no-store" }));
}

export async function matchFestival(input: MatchInput): Promise<MatchResponse> {
  return json(await visitorFetch("/api/festival/match", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }));
}
