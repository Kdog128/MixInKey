/**
 * Turning a public share link off from the DJ's screen (the crowd link, the
 * guest request page): the link is forgotten only once the server confirms
 * it no longer works. A request that fails leaves the link shown as on, with
 * an error, because guests can still use it, and the DJ can try again.
 *
 * Client-safe. Used by `components/crowd/use-remote-crowd.ts` and
 * `components/requests/use-guest-requests.ts`. Key exports:
 * `turnOffShareLink`, `linkQueue`, `TrackedLinks`, `afterTurnOff`,
 * `replaceLink`, `linksToTurnOff`, `shownError`, `supersededLink`,
 * `screensShown`, `LINK_STILL_ON`.
 */

export const LINK_STILL_ON = "Couldn't turn the link off, so it still works. Check the connection and try again.";

/**
 * Asks the server to revoke (`revoke` is the DELETE), then calls `onRevoked`
 * (forget the link) or `onFailed` with the error to show. A 404 counts as
 * revoked: the session isn't there, so neither is its link. True when revoked.
 */
export async function turnOffShareLink(
  revoke: () => Promise<Response | null>,
  { onRevoked, onFailed }: { onRevoked: () => void; onFailed: (error: string) => void }
): Promise<boolean> {
  const res = await revoke().catch(() => null);
  if (res && (res.ok || res.status === 404)) {
    onRevoked();
    return true;
  }
  onFailed(LINK_STILL_ON);
  return false;
}

/**
 * The session whose link should be turned off because the screen moved on to
 * another session (a restarted set), or null. The old link would keep showing
 * the ended set, and no button reaches it any more.
 */
export const supersededLink = (linkSession: string | null, sessionId: string): string | null =>
  linkSession && linkSession !== sessionId ? linkSession : null;

/**
 * Runs a link's changes (open, new link, turn off) one at a time, in the
 * order asked, so a slow answer to an earlier change can't land after a newer
 * one and undo it on screen while the server holds the newer state.
 */
export function linkQueue(): <T>(change: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (change) => {
    const next = last.then(change, change);
    last = next.catch(() => undefined);
    return next;
  };
}

/**
 * A shared link as the DJ's screen tracks it: the live one (`session` +
 * `token`) and, by session, the links whose turn-off failed, which still
 * work until a retry is confirmed.
 */
export interface TrackedLinks {
  session: string | null;
  token: string | null;
  error: string | null;
  failedOff: string[];
}

/** After turning `session`'s link off: confirmed (dropped, and cleared if it's the live one) or failed (kept, to retry). */
export function afterTurnOff<T extends TrackedLinks>(links: T, session: string, revoked: boolean, off: T): T {
  const failedOff = links.failedOff.filter((s) => s !== session);
  if (!revoked) return { ...links, failedOff: [...failedOff, session] };
  return links.session === session || links.session == null ? { ...off, failedOff } : { ...links, failedOff };
}

/** `next` as the live link (or the lack of one), still tracking every link whose turn-off failed. */
export const replaceLink = <T extends TrackedLinks>(links: T, next: T): T => ({ ...next, failedOff: links.failedOff });

/**
 * Every link Stop sharing turns off: each whose turn-off failed, the live one,
 * and the current session's. That last one may not be live yet: a New link
 * queued just after a restart makes it after this list is taken.
 */
export const linksToTurnOff = (links: TrackedLinks, sessionId: string): string[] =>
  [...new Set([...links.failedOff, links.session, sessionId])].filter((s): s is string => s != null);

/**
 * The error to show: while any link whose turn-off failed still works, that
 * stays on screen, whatever later publishes say.
 */
export const shownError = (links: Pick<TrackedLinks, "error" | "failedOff">): string | null => (links.failedOff.length > 0 ? LINK_STILL_ON : links.error);

/**
 * Crowd screens to show as watching: the server's count or Realtime's, and
 * none once there's no live link (Realtime's count belongs to the channel
 * that just closed).
 */
export const screensShown = (links: Pick<TrackedLinks, "token"> & { screens: number }, present: number): number =>
  links.token ? Math.max(links.screens, present) : 0;
