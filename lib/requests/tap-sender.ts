/**
 * A guest's tap reactions on their way to the server (the request page's
 * 🔥 / ❄️ / 🙌). Taps gather for `BATCH_MS`, at most `MAX_TAPS_PER_SEND` of
 * each per batch. Batches go one at a time, in order, and each waits until
 * `GAP_MS` after the last answer, because the server takes one batch a second
 * per guest. A batch turned away as too fast (`retryAfterMs`) is put back
 * for the next send instead of being lost. Pure but for timers.
 *
 * Used by `components/guest/guest-reactions.tsx`. Key exports: `tapSender`,
 * `TapSender`, `TapAnswer`.
 */
import { EMPTY_COUNTS, MAX_TAPS_PER_SEND, type ReactionCounts, type ReactionKind } from "@/lib/requests/model";
import { totalTaps } from "@/lib/requests/reactions";

/** Taps wait this long for company before they go, so a burst is one request. */
export const BATCH_MS = 1200;
/** The server's per-guest pace: one batch a second. */
export const GAP_MS = 1000;

/** The server's answer to a batch: the room's totals, or an error (with a wait when it was too fast). */
export type TapAnswer = { reactions: ReactionCounts } | { error: string; retryAfterMs?: number };

export interface TapSender {
  tap(kind: ReactionKind): void;
  /** Sends and answers on (the default; again after `stop`, as React's dev mode remounts effects). */
  start(): void;
  /** No more sends or answers (the page moved on). */
  stop(): void;
}

const capped = (a: ReactionCounts, b: ReactionCounts): ReactionCounts => ({
  fire: Math.min(MAX_TAPS_PER_SEND, a.fire + b.fire),
  ice: Math.min(MAX_TAPS_PER_SEND, a.ice + b.ice),
  hands: Math.min(MAX_TAPS_PER_SEND, a.hands + b.hands),
});

export function tapSender(send: (counts: ReactionCounts) => Promise<TapAnswer>, onAnswer: (answer: TapAnswer) => void, { batchMs = BATCH_MS, gapMs = GAP_MS } = {}): TapSender {
  let pending: ReactionCounts = { ...EMPTY_COUNTS };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sending = false;
  let stopped = false;
  /** No send before this (a second after the last answer, or the wait the server asked for). */
  let notBefore = Number.NEGATIVE_INFINITY;

  const schedule = (ms: number) => {
    timer ??= setTimeout(() => void run(), ms);
  };

  async function run() {
    timer = null;
    if (sending || stopped) return;
    const wait = notBefore - Date.now();
    if (wait > 0) return schedule(wait);
    const counts = pending;
    pending = { ...EMPTY_COUNTS };
    if (totalTaps(counts) === 0) return;
    sending = true;
    const answer = await send(counts);
    sending = false;
    const tooFast = "error" in answer && answer.retryAfterMs != null;
    notBefore = Date.now() + Math.max(gapMs, tooFast ? answer.retryAfterMs! : 0);
    if (stopped) return;
    if (tooFast) {
      // These taps go with the next batch; a timer a tap already set just waits for `notBefore`.
      pending = capped(counts, pending);
      return schedule(notBefore - Date.now());
    }
    onAnswer(answer);
    if (totalTaps(pending) > 0) schedule(gapMs);
  }

  return {
    tap(kind) {
      if (stopped) return;
      if (pending[kind] < MAX_TAPS_PER_SEND) pending = { ...pending, [kind]: pending[kind] + 1 };
      schedule(batchMs);
    },
    start() {
      stopped = false;
      if (totalTaps(pending) > 0) schedule(batchMs);
    },
    stop() {
      stopped = true;
      if (timer != null) clearTimeout(timer);
      timer = null;
    },
  };
}
