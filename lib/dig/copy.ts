/**
 * Dig's user-facing copy in one place: error codes with their HTTP status
 * and message (every failure the API returns), and the reaction/bench toasts
 * in Krate's voice (`qa/KRATE_SPEC.md` §3.9 and §6). Pure; client and server.
 *
 * Key exports: `DIG_ERRORS`, `DigErrorCode`, `digError`, `TOASTS`, `Toast`.
 */
import { trackLine } from "@/lib/dig/model";

export const DIG_ERRORS = {
  no_key: { status: 503, paused: true, message: "Research is paused: this site has no working Perplexity API key, so new digs can't run. Your gigs and pools still work." },
  cap_visitor: { status: 429, paused: true, message: "Research is paused for today: you've used today's digs. It resets at midnight UTC, and your saved pools still work." },
  cap_global: { status: 429, paused: true, message: "Research is paused for today: MixInKey has used its research budget for the day. It resets at midnight UTC, and your saved pools still work." },
  nothing_verified: { status: 200, paused: false, message: "Nothing verified. Check the research log, then re-dig." },
  provider_timeout: { status: 504, paused: false, message: "Research timed out: the web search didn't answer. Re-dig to try again." },
  rate_limited: { status: 429, paused: false, message: "The research service is busy. Re-dig in a minute." },
  bad_response: { status: 502, paused: false, message: "Research came back unreadable. Re-dig to try again." },
  no_brief: { status: 400, paused: false, message: "Describe the night first: research needs a brief of a few words." },
  bench_stuck: { status: 200, paused: false, message: "Bench couldn't refill: nothing new mixes with your 🔥 tracks yet. Re-dig for fresh research." },
  internal: { status: 500, paused: false, message: "Research hit an unexpected error. Re-dig to try again." },
  run_active: { status: 409, paused: false, message: "Research is already running for this gig." },
  locked: { status: 409, paused: false, message: "Locked tracks can't be skipped or iced. Unlock it first." },
  pool_full: { status: 409, paused: false, message: "The pool is full of locked tracks, so nothing can move to the bench." },
  needs_migration: { status: 503, paused: false, message: "Dig needs a database update that hasn't been applied to this site yet. Everything else keeps working." },
  not_found: { status: 404, paused: false, message: "Not found" },
  no_spotify_match: { status: 422, paused: false, message: "This track has no Spotify match, so it can't go into a gig's pool. Add it to a set in the Set Planner instead." },
} as const;

export type DigErrorCode = keyof typeof DIG_ERRORS;

/** `{ error, code, paused }` and its status, for a route response. */
export function digError(code: DigErrorCode, message?: string): { body: { error: string; code: DigErrorCode; paused: boolean }; status: number } {
  const { status, paused, message: copy } = DIG_ERRORS[code];
  return { body: { error: message ?? copy, code, paused }, status };
}

export interface Toast {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
}

type Named = { artist: string; title: string; mix?: string | null };

export const TOASTS = {
  fire: (): Toast => ({ title: "Fire. Finding more like this for the bench." }),
  iced: (replacement: Named): Toast => ({ title: "Iced. Replaced and steering away from that lane.", description: trackLine(replacement) }),
  skipped: (replacement: Named): Toast => ({ title: "Skipped. Replaced from the bench.", description: trackLine(replacement) }),
  benchEmpty: (removed: Named): Toast => ({ title: "Removed. Bench is empty, refilling now.", description: trackLine(removed) }),
  reactionFailed: (message: string): Toast => ({ title: "Could not apply reaction", description: message, variant: "destructive" }),
  poolStays50: (demoted: Named): Toast => ({ title: "Pool stays at 50", description: `Benched: ${trackLine(demoted)}` }),
  addFailed: (message: string): Toast => ({ title: "Could not add", description: message, variant: "destructive" }),
  learnedReset: (): Toast => ({ title: "Learned signals cleared" }),
  quizSaved: (): Toast => ({ title: "Saved. Every new dig is tuned to you." }),
  listeningSaved: (label: string, artists: number): Toast => ({ title: `Listening synced: ${artists} top artists`, description: `${label}. Every new dig leans toward them.` }),
  listeningRemoved: (label: string): Toast => ({ title: "Listening removed", description: `${label} no longer shapes your digs.` }),
  benchStuck: (): Toast => ({ title: "Bench couldn't refill", description: "Nothing new mixes with your 🔥 tracks yet. Re-dig for fresh research." }),
};
