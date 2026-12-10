/**
 * Links into the Set Planner as URL state: `?set=<saved set id>` loads that
 * saved set, `&gig=<gig id>` links the working set to the gig, and
 * `&at=<index>` points out the transition from that row into the next (it's
 * highlighted and scrolled to, like a pacing alert's "Show me").
 *
 * Used by Prep (a red transition's "Fix in the planner") and read by
 * `app/setlist/page.tsx`. Key exports: `plannerHref`, `readPlannerLink`,
 * `PlannerLink`.
 */

export interface PlannerLink {
  set?: string | null;
  gig?: string | null;
  at?: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function plannerHref({ set, gig, at }: PlannerLink): string {
  const params = new URLSearchParams();
  if (set) params.set("set", set);
  if (gig) params.set("gig", gig);
  if (at != null) params.set("at", String(at));
  const query = params.toString();
  return query ? `/setlist?${query}` : "/setlist";
}

/** The link's parts from a planner URL's search params; ids that aren't uuids are dropped. */
export function readPlannerLink(params: URLSearchParams): PlannerLink {
  const id = (key: string) => {
    const value = params.get(key)?.trim();
    return value && UUID.test(value) ? value : null;
  };
  const at = Number(params.get("at"));
  return { set: id("set"), gig: id("gig"), at: params.has("at") && Number.isInteger(at) && at >= 0 ? at : null };
}
