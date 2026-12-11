/**
 * Venues as the app sees them (Phase 13): the API shapes, the Zod schemas
 * for creating and editing one, row mapping, and the two residencies seeded
 * for every visitor. Safe to import from client and server code.
 *
 * Key exports: `Venue`, `VenueOverrides`, `LearnedProfile`, `VenueProfile`,
 * `VenueDetail`, `VenueSummary`, `GigVenue`, `VENUE_COLUMNS`, `SEED_VENUES`, `toVenue`,
 * `effectiveProfile`, `createVenueSchema`, `updateVenueSchema`,
 * `setGigVenueSchema`.
 */
import { z } from "zod";
import type { GigStatus } from "@/lib/cycle";

/** The DJ's own read of the room. Each field set here wins over what reviewed gigs taught. */
export interface VenueOverrides {
  peak_bpm_min?: number | null;
  peak_bpm_max?: number | null;
  genres?: string[];
  /** What works in this room, in the DJ's words. */
  works?: string;
  /** What to avoid. */
  avoid?: string;
}

export interface Venue {
  id: string;
  name: string;
  city: string | null;
  room_size: number | null;
  typical_crowd: string;
  /** `HH:MM`, venue-local. */
  usual_start: string | null;
  usual_end: string | null;
  timezone: string | null;
  residency: boolean;
  profile: VenueOverrides;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProfileTrack {
  title: string;
  artist: string;
  spotify_id: string | null;
  bpm: number | null;
  camelot: string | null;
  /** Crowd and review reactions, summed (positive: landed). */
  score: number;
}

/** What reviewed gigs at the venue taught (computed on read, never stored). */
export interface LearnedProfile {
  /** Reviewed gigs with a perform log or review reactions. */
  gigs: number;
  /** `HH:MM`, venue-local: when energy peaked (median across gigs). */
  peak_time: string | null;
  peak_bpm: { min: number; max: number } | null;
  /** Genres of the tracks that landed, best first. */
  genres: { name: string; score: number }[];
  best_tracks: ProfileTrack[];
  /** Tracks that got iced (crowd ❄️ or a negative review), worst first. */
  iced: ProfileTrack[];
}

/** The overrides and the learned profile merged: what briefs and recommendations use. */
export interface VenueProfile {
  peak_bpm: { min: number; max: number } | null;
  peak_time: string | null;
  genres: string[];
  works: string;
  avoid: string;
  best_tracks: ProfileTrack[];
  iced: ProfileTrack[];
}

export interface VenueGig {
  id: string;
  name: string;
  gig_date: string | null;
  status: GigStatus;
}

export interface VenueDetail {
  venue: Venue;
  learned: LearnedProfile;
  profile: VenueProfile;
  /** Gigs at this venue, newest first. */
  gigs: VenueGig[];
}

/** `GET /api/venues`: a venue with what it has seen. Peak tempo and genres are the effective profile's. */
export interface VenueSummary extends Venue {
  stats: {
    gigs: number;
    /** The latest gig before the visitor's today, and the soonest from today on; `YYYY-MM-DD`. */
    last_gig_date: string | null;
    next_gig_date: string | null;
    peak_bpm: { min: number; max: number } | null;
    /** Top three. */
    genres: string[];
  };
}

/** `GET /api/gigs/[id]/venue`: the gig's venue (with its profile) and the venues to pick from. */
export interface GigVenue {
  venue: Venue | null;
  profile: VenueProfile | null;
  learned_from: number;
  venues: Venue[];
}

export const VENUE_COLUMNS =
  "id, name, city, room_size, typical_crowd, usual_start, usual_end, timezone, residency, profile, archived_at, created_at, updated_at";

/** DJ KYN's residencies, seeded once per visitor (`venues.seed_key`). Only what the owner said: names. */
export const SEED_VENUES = [
  { seed_key: "the-blue-light", name: "The Blue Light", residency: true },
  { seed_key: "question-mark-tavern", name: "Question Mark Tavern", residency: true },
] as const;

const hhmm = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 5) : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

function toOverrides(value: unknown): VenueOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  return {
    peak_bpm_min: num(v.peak_bpm_min),
    peak_bpm_max: num(v.peak_bpm_max),
    genres: Array.isArray(v.genres) ? v.genres.filter((g): g is string => typeof g === "string") : [],
    works: typeof v.works === "string" ? v.works : "",
    avoid: typeof v.avoid === "string" ? v.avoid : "",
  };
}

/** A `venues` row (selected with `VENUE_COLUMNS`) as the API returns it. */
export function toVenue(row: Record<string, unknown>): Venue {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    city: (row.city as string | null) || null,
    room_size: num(row.room_size),
    typical_crowd: typeof row.typical_crowd === "string" ? row.typical_crowd : "",
    usual_start: hhmm(row.usual_start),
    usual_end: hhmm(row.usual_end),
    timezone: (row.timezone as string | null) || null,
    residency: row.residency === true,
    profile: toOverrides(row.profile),
    archived: row.archived_at != null,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  };
}

/** The DJ's overrides over the learned profile, field by field. */
export function effectiveProfile(overrides: VenueOverrides, learned: LearnedProfile): VenueProfile {
  const { peak_bpm_min: min, peak_bpm_max: max } = overrides;
  return {
    peak_bpm: min != null && max != null ? { min, max } : learned.peak_bpm,
    peak_time: learned.peak_time,
    genres: overrides.genres?.length ? overrides.genres : learned.genres.map((g) => g.name),
    works: overrides.works ?? "",
    avoid: overrides.avoid ?? "",
    best_tracks: learned.best_tracks,
    iced: learned.iced,
  };
}

const time = z.iso.time().transform((value) => value.slice(0, 5)).nullable();
const bpm = z.number().min(40).max(250).nullable();

const overridesSchema = z
  .object({
    peak_bpm_min: bpm,
    peak_bpm_max: bpm,
    genres: z.array(z.string().trim().min(1).max(60)).max(12),
    works: z.string().trim().max(1000),
    avoid: z.string().trim().max(1000),
  })
  .partial()
  .strict()
  // effectiveProfile uses a peak BPM override only as a pair, so one bound alone would be saved and then ignored.
  .refine((p) => (p.peak_bpm_min == null) === (p.peak_bpm_max == null), {
    message: "Set both ends of the peak BPM range, or neither",
    path: ["peak_bpm_max"],
  })
  .refine(
    (p) => p.peak_bpm_min == null || p.peak_bpm_max == null || p.peak_bpm_min <= p.peak_bpm_max,
    { message: "The peak BPM range runs low to high", path: ["peak_bpm_max"] }
  );

const venueFields = z.object({
  name: z.string().trim().min(1, "Give the venue a name").max(200),
  city: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .transform((city) => city || null),
  room_size: z.number().int().min(1).max(100000).nullable(),
  typical_crowd: z.string().trim().max(2000),
  usual_start: time,
  usual_end: time,
  timezone: z.string().trim().max(64).nullable(),
  residency: z.boolean(),
  profile: overridesSchema,
});

export const createVenueSchema = venueFields.partial().required({ name: true }).strict();

export const updateVenueSchema = venueFields
  .extend({ archived: z.boolean() })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, "Nothing to update");

export const setGigVenueSchema = z.object({ venue_id: z.uuid().nullable() }).strict();

export type CreateVenueInput = z.infer<typeof createVenueSchema>;
export type UpdateVenueInput = z.infer<typeof updateVenueSchema>;
