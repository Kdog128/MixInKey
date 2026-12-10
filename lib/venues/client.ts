/**
 * Browser calls for venues, scoped to the visitor. Failures throw
 * `GigsApiError`; `isGigsUnavailable(err)` (from `lib/gigs/client`) is true
 * when the database can't serve venues yet.
 *
 * Used by `components/venues/*` and the venue pages. Key exports:
 * `fetchVenues`, `createVenue`, `fetchVenue`, `updateVenue`, `fetchGigVenue`,
 * `setGigVenue`.
 */
import { callGigsApi } from "@/lib/gigs/client";
import type { CreateVenueInput, GigVenue, UpdateVenueInput, Venue, VenueDetail, VenueSummary } from "@/lib/venues/model";

const venuePath = (id: string) => `/api/venues/${encodeURIComponent(id)}`;
const gigVenuePath = (gigId: string) => `/api/gigs/${encodeURIComponent(gigId)}/venue`;

export const fetchVenues = ({ archived = false } = {}) =>
  callGigsApi<{ venues: VenueSummary[] }>(`/api/venues${archived ? "?archived=1" : ""}`).then((data) => data.venues);

export const createVenue = (input: CreateVenueInput) =>
  callGigsApi<{ venue: Venue }>("/api/venues", {
    method: "POST",
    body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...input },
  }).then((data) => data.venue);

export const fetchVenue = (id: string) => callGigsApi<VenueDetail>(venuePath(id));

export const updateVenue = (id: string, patch: UpdateVenueInput) =>
  callGigsApi<{ venue: Venue }>(venuePath(id), { method: "PATCH", body: patch }).then((data) => data.venue);

export const fetchGigVenue = (gigId: string) => callGigsApi<GigVenue>(gigVenuePath(gigId));

export const setGigVenue = (gigId: string, venueId: string | null) =>
  callGigsApi<GigVenue>(gigVenuePath(gigId), { method: "PUT", body: { venue_id: venueId } });
