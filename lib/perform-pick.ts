/**
 * What the `/perform` launcher is asked to play, as URL state:
 * `?set=local` (the Set Planner's working set, optionally `&name=` for its
 * label), `?set=<saved set id>` or `?gig=<gig id>` (the gig's linked set);
 * `&mode=perform` while full-screen Perform mode is open on it, `&mode=chill`
 * for Chill mode (so a reload in the booth or at the party comes straight
 * back to it).
 *
 * Used by the launcher (`components/perform-launcher/`), the Set Planner's
 * "Perform this set →" button and the gig page. Key exports: `PerformPick`,
 * `LaunchMode`, `parsePerformPick`, `parsePerformMode`, `performHref`,
 * `performPickKey`.
 */

export type PerformPick = { kind: "local" } | { kind: "set"; id: string } | { kind: "gig"; id: string };

/** The full-screen modes the launcher opens. */
export type LaunchMode = "perform" | "chill";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const one = (value: string | string[] | null | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || null;

export function parsePerformPick(params: {
  set?: string | string[] | null;
  gig?: string | string[] | null;
}): PerformPick | null {
  const gig = one(params.gig);
  if (gig && UUID.test(gig)) return { kind: "gig", id: gig };
  const set = one(params.set);
  if (set === "local") return { kind: "local" };
  if (set && UUID.test(set)) return { kind: "set", id: set };
  return null;
}

/** The full-screen mode the URL asks for, if any. */
export function parsePerformMode(params: { mode?: string | string[] | null }): LaunchMode | null {
  const mode = one(params.mode);
  return mode === "perform" || mode === "chill" ? mode : null;
}

export function performHref(pick: PerformPick, name?: string | null, { mode = null }: { mode?: LaunchMode | null } = {}): string {
  const params = new URLSearchParams(
    pick.kind === "local" ? { set: "local" } : pick.kind === "set" ? { set: pick.id } : { gig: pick.id }
  );
  if (pick.kind === "local" && name?.trim()) params.set("name", name.trim());
  if (mode) params.set("mode", mode);
  return `/perform?${params}`;
}

/** Stable identity of a pick (`local`, `set:<id>`, `gig:<id>`). */
export function performPickKey(pick: PerformPick): string {
  return pick.kind === "local" ? "local" : `${pick.kind}:${pick.id}`;
}
