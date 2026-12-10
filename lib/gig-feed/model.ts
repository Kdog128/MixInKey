/**
 * The public gigs feed's shapes (Phase 14): the owner's feed settings, a
 * gig's publication (what the feed shows about it), the public feed itself,
 * and the Zod schemas for the owner's edits. Safe to import from client and
 * server code.
 *
 * Key exports: `FeedSettings`, `Publication`, `FeedGig`, `GigFeed`,
 * `FEED_VERSION`, `feedSettingsSchema`, `publicationSchema`.
 */
import { z } from "zod";

/** Bumped only for breaking changes to `GigFeed`; additions keep it. */
export const FEED_VERSION = 1;

/** The owner's feed, as `/api/gig-feed` returns it. The token only appears inside the URLs. */
export interface FeedSettings {
  /** The name it's published under, e.g. "DJ KYN". */
  title: string;
  json_url: string;
  ical_url: string;
  created_at: string;
}

/** A gig on the owner's feed, for the list on `/gigs`. */
export interface PublishedGig {
  gig_id: string;
  name: string;
  gig_date: string | null;
}

/** What the feed shows about one gig (a `gig_publications` row). */
export interface Publication {
  /** The venue as the public sees it; the gig's venue notes stay private. */
  venue: string | null;
  /** false: the feed shows the date only. */
  show_times: boolean;
  flyer_url: string | null;
  /** Pasted after the show; a shared MixInKey tracklist takes precedence. */
  tracklist_url: string | null;
}

/** One gig in the public feed. Times are the venue's wall clock. */
export interface FeedGig {
  id: string;
  title: string;
  /** `YYYY-MM-DD`; null while the date is to be announced. */
  date: string | null;
  /** `HH:MM`, or null when unknown or hidden. An end before the start is the next morning. */
  start_time: string | null;
  end_time: string | null;
  /** IANA zone of the times, e.g. "America/Los_Angeles". */
  timezone: string | null;
  /** ISO 8601 with the zone's offset (no offset when the zone is unknown); null when the time is. */
  starts_at: string | null;
  ends_at: string | null;
  venue: string | null;
  flyer_url: string | null;
  /** Past gigs only. */
  tracklist_url: string | null;
  /** Past gigs only: the SoundCloud/Mixcloud recording of the set. */
  recording_url: string | null;
  updated_at: string;
}

/** `GET /feeds/<token>/gigs.json`. */
export interface GigFeed {
  version: typeof FEED_VERSION;
  title: string;
  /** The same gigs as a calendar to subscribe to. */
  ical_url: string;
  generated_at: string;
  /** Soonest first; undated gigs last. */
  upcoming: FeedGig[];
  /** Most recent first. */
  past: FeedGig[];
}

export const feedSettingsSchema = z
  .object({
    title: z.string().trim().max(100, "Keep the name under 100 characters"),
    /** Replace the token: the old URLs stop working. */
    new_link: z.boolean().optional(),
  })
  .strict();

const link = z.httpUrl("Use a full https:// link").max(2000).nullable();

export const publicationSchema = z
  .object({
    venue: z
      .string()
      .trim()
      .max(200, "Keep the venue under 200 characters")
      .nullable()
      .transform((venue) => venue || null),
    show_times: z.boolean(),
    flyer_url: link,
    tracklist_url: link,
  })
  .strict();

export type FeedSettingsInput = z.infer<typeof feedSettingsSchema>;
export type PublicationInput = z.infer<typeof publicationSchema>;
