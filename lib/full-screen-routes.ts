/**
 * Routes that are one full-screen layer (`fixed inset-0`) over the app: the
 * guest pages a phone opens from a QR (`/request/<token>`, `/party/<token>`)
 * and the crowd screens (`/crowd/<token>`, `/perform/crowd`). The app's nav
 * and artwork wall would sit hidden underneath, so they aren't rendered there:
 * nothing invisible in the tab order, and no cover art downloaded on a
 * guest's phone for a wall nobody sees.
 *
 * Used by `components/app-sidebar.tsx`, `components/app-mobile-nav.tsx` and
 * `components/artwork-mosaic-wall.tsx`. Key export: `isFullScreenPath`.
 */
const FULL_SCREEN_PREFIXES = ["/request/", "/party/", "/crowd/", "/perform/crowd"] as const;

export function isFullScreenPath(pathname: string): boolean {
  return FULL_SCREEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
