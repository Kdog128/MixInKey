/**
 * Browser calls for the mashup finder and saved ideas, scoped to the
 * visitor. Failures throw `GigsApiError`; `isGigsUnavailable(err)` (from
 * `lib/gigs/client`) is true when ideas can't be saved yet.
 *
 * Used by `components/mashups/*` and `app/mashups`. Key exports:
 * `findMashups`, `fetchIdeas`, `saveIdea`, `deleteIdea`, `fetchSavedSets`.
 */
import { callGigsApi } from "@/lib/gigs/client";
import type { FindInput, FindResult, MashupIdea, SaveIdeaInput } from "@/lib/mashups/model";

export const findMashups = (input: FindInput) => callGigsApi<FindResult>("/api/mashups", { method: "POST", body: input });

export const fetchIdeas = ({ gigId }: { gigId?: string } = {}) =>
  callGigsApi<{ ideas: MashupIdea[] }>(`/api/mashup-ideas${gigId ? `?gig_id=${encodeURIComponent(gigId)}` : ""}`).then((d) => d.ideas);

export const saveIdea = (input: SaveIdeaInput) =>
  callGigsApi<{ idea: MashupIdea }>("/api/mashup-ideas", { method: "POST", body: input }).then((d) => d.idea);

export const deleteIdea = (id: string) => callGigsApi<{ id: string }>(`/api/mashup-ideas/${encodeURIComponent(id)}`, { method: "DELETE" });

/** The visitor's saved sets (Set Planner), to save an idea to. */
export const fetchSavedSets = () =>
  callGigsApi<{ setlists: Array<{ id: string; name: string }> }>("/api/setlists").then((d) => d.setlists);
