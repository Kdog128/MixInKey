/**
 * Browser calls for the public gigs feed, scoped to the visitor. Failures
 * throw `GigsApiError`; `isGigsUnavailable(err)` (from `lib/gigs/client`) is
 * true when the database can't serve the feed yet.
 *
 * Used by `components/gig-feed/*`. Key exports: `fetchFeed`, `saveFeed`,
 * `deleteFeed`, `fetchPublication`, `savePublication`, `deletePublication`.
 */
import type { FeedSettings, FeedSettingsInput, Publication, PublicationInput, PublishedGig } from "@/lib/gig-feed/model";
import { callGigsApi } from "@/lib/gigs/client";

const publicationPath = (gigId: string) => `/api/gigs/${encodeURIComponent(gigId)}/publication`;

export const fetchFeed = () => callGigsApi<{ feed: FeedSettings | null; published: PublishedGig[] }>("/api/gig-feed");

export const saveFeed = (input: FeedSettingsInput) =>
  callGigsApi<{ feed: FeedSettings }>("/api/gig-feed", { method: "PUT", body: input }).then((data) => data.feed);

export const deleteFeed = () => callGigsApi<{ deleted: true }>("/api/gig-feed", { method: "DELETE" });

export const fetchPublication = (gigId: string) =>
  callGigsApi<{ publication: Publication | null; feed_on: boolean; shared_tracklist_url: string | null }>(publicationPath(gigId));

export const savePublication = (gigId: string, input: PublicationInput) =>
  callGigsApi<{ publication: Publication }>(publicationPath(gigId), { method: "PUT", body: input }).then((data) => data.publication);

export const deletePublication = (gigId: string) => callGigsApi<{ deleted: true }>(publicationPath(gigId), { method: "DELETE" });
