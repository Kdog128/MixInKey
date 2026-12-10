/**
 * Turning a public share link off from the DJ's screen (the crowd link, the
 * guest request page): the link is forgotten only once the server confirms
 * it no longer works. A request that fails leaves the link shown as on, with
 * an error, because guests can still use it, and the DJ can try again.
 *
 * Client-safe. Used by `components/crowd/use-remote-crowd.ts` and
 * `components/requests/use-guest-requests.ts`. Key exports:
 * `turnOffShareLink`, `supersededLink`, `LINK_STILL_ON`.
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
