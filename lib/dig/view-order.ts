/**
 * Which `DigView` the gig page keeps when its polls and mutations overlap:
 * always the newest. Pure; `useGigDig` asks before applying each answer.
 *
 * - A mutation starting drops the polls already in flight (they left before
 *   it and would undo it).
 * - A mutation's answer is applied only if no newer mutation has started
 *   (a slow earlier one would roll back the newer change). Applying it also
 *   drops polls that left while it was in flight, which carry the view from
 *   before it.
 * - A poll's answer is applied only if nothing above happened since it left.
 *
 * Key exports: `viewOrder`, `ViewOrder`.
 */
export interface ViewOrder {
  /** A poll is leaving; call the result with its answer in hand: apply it? */
  poll(): () => boolean;
  /** A mutation is starting; call the result with its answer in hand: apply it? */
  mutation(): () => boolean;
}

export function viewOrder(): ViewOrder {
  let seq = 0;
  return {
    poll() {
      const mine = seq;
      return () => mine === seq;
    },
    mutation() {
      const mine = ++seq;
      return () => {
        if (mine !== seq) return false;
        seq++;
        return true;
      };
    },
  };
}
