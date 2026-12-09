/**
 * Festival Match's user-facing errors: every failure `/api/festival/match`
 * answers, with its HTTP status and whether URL research is paused (the
 * page then shows the message on the festival-page field and keeps the
 * paste box working). Pure; client and server.
 *
 * Key exports: `FESTIVAL_ERRORS`, `FestivalErrorCode`, `FestivalError`,
 * `ResearchStatus`.
 */

const PASTE = "Paste the lineup instead: that always works.";

export const FESTIVAL_ERRORS = {
  no_key: { status: 503, paused: true, message: `Looking up a festival page needs web research, and this site has no Perplexity API key (PERPLEXITY_API_KEY). ${PASTE}` },
  cap_visitor: { status: 429, paused: true, message: `Research is paused for today: you've used today's research (digs and festival lookups share it). It resets at midnight UTC. ${PASTE}` },
  cap_global: { status: 429, paused: true, message: `Research is paused for today: MixInKey has used its research budget for the day. It resets at midnight UTC. ${PASTE}` },
  needs_migration: { status: 503, paused: true, message: `Looking up festival pages needs a database update that hasn't been applied to this site yet. ${PASTE}` },
  not_found: { status: 422, paused: false, message: "Couldn't find a published lineup for that page. Check the address, or paste the lineup." },
  provider_timeout: { status: 504, paused: false, message: "The festival lookup timed out. Try again, or paste the lineup." },
  rate_limited: { status: 429, paused: false, message: "The research service is busy. Try again in a minute, or paste the lineup." },
  bad_response: { status: 502, paused: false, message: "The festival lookup came back unreadable. Try again, or paste the lineup." },
  bad_url: { status: 400, paused: false, message: "That doesn't look like a festival page." },
  empty_lineup: { status: 422, paused: false, message: "No artist names found. Paste one act per line, or separate them with commas." },
} as const;

export type FestivalErrorCode = keyof typeof FESTIVAL_ERRORS;

export class FestivalError extends Error {
  constructor(
    readonly code: FestivalErrorCode,
    message: string = FESTIVAL_ERRORS[code].message
  ) {
    super(message);
    this.name = "FestivalError";
  }
}

/** Whether festival pages can be looked up right now (pasting always works). */
export interface ResearchStatus {
  paused: boolean;
  code: FestivalErrorCode | null;
  reason: string | null;
}
