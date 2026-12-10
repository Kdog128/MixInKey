/**
 * Whether the desktop sidebar's Tools group is open: open by default, and a
 * visitor's choice is kept in a cookie so the server renders the sidebar the
 * way they left it (no flash on load).
 *
 * Used by `app/layout.tsx` (reads it) and `components/app-sidebar.tsx`
 * (toggles it). Key exports: `NAV_TOOLS_COOKIE`, `navToolsOpen`,
 * `navToolsCookie`.
 */
export const NAV_TOOLS_COOKIE = "mixinkey-nav-tools";

/** The cookie's value → open? Anything but `closed` (including no cookie) is open. */
export function navToolsOpen(value: string | undefined): boolean {
  return value !== "closed";
}

/** A `document.cookie` assignment that remembers the choice for a year. */
export function navToolsCookie(open: boolean): string {
  return `${NAV_TOOLS_COOKIE}=${open ? "open" : "closed"}; path=/; max-age=31536000; samesite=lax`;
}
