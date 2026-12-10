/**
 * Crowd screens on other devices seen lately, per perform session, in this
 * server process's memory: each poll of a crowd link names its screen, and
 * the DJ screen's publish answers how many polled in the last
 * `SCREEN_TTL_MS`. Nothing is written to the database — a token stays
 * read-only. On a serverless host each instance sees only its own polls, so
 * this is a lower bound; with Supabase Realtime the DJ screen counts remote
 * screens by presence instead.
 *
 * Key exports: `sawScreen`, `screensSeen`, `SCREEN_TTL_MS`.
 */

export const SCREEN_TTL_MS = 15_000;
const MAX_SESSIONS = 1000;
const MAX_SCREENS = 50;

type Seen = Map<string, Map<string, number>>;
const holder = globalThis as typeof globalThis & { __mixinkeyCrowdScreens?: Seen };
// One map per process, whichever route bundle loads this first.
const seen: Seen = (holder.__mixinkeyCrowdScreens ??= new Map());

function prune(screens: Map<string, number>, now: number) {
  for (const [id, at] of screens) if (now - at > SCREEN_TTL_MS) screens.delete(id);
}

export function sawScreen(sessionId: string, screenId: string, now = Date.now()): void {
  let screens = seen.get(sessionId);
  if (!screens) {
    if (seen.size >= MAX_SESSIONS) seen.delete(seen.keys().next().value!);
    screens = new Map();
    seen.set(sessionId, screens);
  }
  prune(screens, now);
  if (screens.size < MAX_SCREENS || screens.has(screenId)) screens.set(screenId, now);
}

export function screensSeen(sessionId: string, now = Date.now()): number {
  const screens = seen.get(sessionId);
  if (!screens) return 0;
  prune(screens, now);
  return screens.size;
}
