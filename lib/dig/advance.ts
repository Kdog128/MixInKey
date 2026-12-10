/**
 * One pending advance at a time, for Dig's one-question-per-step flows (the
 * taste quiz, the seed-one-track questions): the picked answer stays lit for
 * a moment, then the flow moves on. A pick while one is pending is ignored,
 * so a double-click can't skip a question or save twice; `cancel` drops it
 * (Back, Clear, the flow unmounting).
 *
 * Key exports: `advancer`, `Advancer`.
 */
export interface Advancer {
  /** An advance is scheduled and hasn't run yet. */
  readonly pending: boolean;
  /** Runs `then` after the delay, unless one is already pending (returns false then). */
  schedule(then: () => void): boolean;
  cancel(): void;
}

export function advancer(ms: number): Advancer {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    get pending() {
      return timer != null;
    },
    schedule(then) {
      if (timer != null) return false;
      timer = setTimeout(() => {
        timer = null;
        then();
      }, ms);
      return true;
    },
    cancel() {
      if (timer != null) clearTimeout(timer);
      timer = null;
    },
  };
}
