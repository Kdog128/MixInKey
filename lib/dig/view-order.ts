/**
 * Which `DigView` the gig page keeps when its polls and mutations overlap:
 * the newest. Pure; `useGigDig` asks before applying each answer.
 *
 * - A mutation starting drops the polls already in flight (they left before
 *   it and would undo it).
 * - A mutation's answer is applied only if no newer mutation has started (a
 *   slow earlier one would roll back the newer change). Applying it also
 *   drops polls that left while it was in flight, which carry the view from
 *   before it.
 * - Overlapping mutations can be saved in either order, so the newest one to
 *   start may not hold the others' changes. Once the last of them settles,
 *   `reconcile` asks for one fresh read of the server's view, and polls still
 *   in flight are dropped so they can't land after it.
 * - A poll's answer is applied only if nothing above happened since it left.
 *
 * Key exports: `viewOrder`, `ViewOrder`.
 */
export interface ViewOrder {
  /** A poll is leaving; call the result with its answer in hand: apply it? */
  poll(): () => boolean;
  /** A mutation is starting; call the result once it settles (answer or error). */
  mutation(): () => { apply: boolean; reconcile: boolean };
}

export function viewOrder(): ViewOrder {
  let seq = 0;
  let inFlight = 0;
  let overlapped = false;
  return {
    poll() {
      const mine = seq;
      return () => mine === seq;
    },
    mutation() {
      const mine = ++seq;
      inFlight++;
      if (inFlight > 1) overlapped = true;
      let settled = false;
      return () => {
        if (settled) return { apply: false, reconcile: false };
        settled = true;
        inFlight--;
        const apply = mine === seq;
        if (apply) seq++;
        const reconcile = inFlight === 0 && overlapped;
        // Polls that left before this read may lack a mutation saved last: only the reconcile read counts.
        if (reconcile) seq++;
        if (inFlight === 0) overlapped = false;
        return { apply, reconcile };
      };
    },
  };
}
