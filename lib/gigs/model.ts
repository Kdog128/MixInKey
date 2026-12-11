/**
 * The gig as the app sees it: the API shape, the Zod schemas for creating
 * and editing one, and small display helpers. Safe to import from client and
 * server code.
 *
 * Key exports: `Gig`, `GigSet`, `GigReview`, `GIG_COLUMNS`, `createGigSchema`,
 * `updateGigSchema`, `reviewGigSchema`, `CreateGigInput`, `UpdateGigInput`,
 * `ReviewGigInput`, `toGig`,
 * `splitGigsByDate`, `formatGigDate`, `formatGigTimes`, `localIsoDate`.
 */
import { z } from "zod";
import { GIG_STATUSES, type GigStatus } from "@/lib/cycle";
import { briefSettingsSchema } from "@/lib/dig/brief";
import { mixUrlSchema } from "@/lib/mix-embed";
import { gigPrepPatchSchema, readPrep, type GigPrep } from "@/lib/prep/model";

/** A saved set linked to the gig through `setlists.gig_id`. */
export interface GigSet {
  id: string;
  name: string;
  created_at: string;
  track_count: number;
}

/** The post-set review (Phase 6): the DJ's 1–5 rating and notes, on the gig row. */
export interface GigReview {
  rating: number | null;
  notes: string;
  reviewed_at: string | null;
}

export interface Gig {
  id: string;
  name: string;
  brief: string;
  /** Brief settings: Krate's keys plus popularity and wanted tracks (`lib/dig/brief.ts`). */
  brief_settings: Record<string, unknown>;
  /** `YYYY-MM-DD`. */
  gig_date: string | null;
  /** `HH:MM`, venue-local wall clock; an end before the start runs past midnight. */
  start_time: string | null;
  end_time: string | null;
  peak_time: string | null;
  /** IANA zone the times are in. */
  timezone: string | null;
  venue_notes: string;
  vibe_notes: string;
  status: GigStatus;
  /** Prep checklist state: acknowledged transitions, owned tracks, last export (`lib/prep/model.ts`). */
  prep: GigPrep;
  review: GigReview;
  /** The recorded mix on SoundCloud or Mixcloud (canonical https link, `lib/mix-embed.ts`), shown on the shared tracklist. */
  mix_url: string | null;
  created_at: string;
  updated_at: string;
  /** Linked saved sets, newest first. */
  sets: GigSet[];
  /** On `GET /api/gigs` only: pool size, whether research is running and the pool's first cover (null before the Dig migration). */
  dig?: { pool_count: number; researching: boolean; cover: string | null } | null;
}

/** Columns read from `gigs` (never `client_id`). */
export const GIG_COLUMNS =
  "id, name, brief, brief_settings, gig_date, start_time, end_time, peak_time, timezone, venue_notes, vibe_notes, status, prep, review_rating, review_notes, reviewed_at, mix_url, created_at, updated_at";

const time = z.iso.time().transform((value) => value.slice(0, 5)).nullable();

const timezone = z
  .string()
  .trim()
  .max(64)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone")
  .nullable();

const gigFields = z.object({
  name: z.string().trim().min(1, "Give the gig a name").max(200, "Keep the name under 200 characters"),
  brief: z.string().trim().max(4000),
  /** Krate's optional settings plus popularity and wanted tracks (`lib/dig/brief.ts`). */
  brief_settings: briefSettingsSchema,
  gig_date: z.iso.date().nullable(),
  start_time: time,
  end_time: time,
  peak_time: time,
  timezone,
  venue_notes: z.string().trim().max(2000),
  vibe_notes: z.string().trim().max(2000),
});

export const createGigSchema = gigFields.partial().required({ name: true }).strict();

export const updateGigSchema = gigFields
  .extend({
    status: z.enum(GIG_STATUSES),
    /** Link a saved set to the gig. Linking moves a digging gig to planned. */
    link_set_id: z.uuid(),
    unlink_set_id: z.uuid(),
    /** Merged into the stored Prep state key by key. */
    prep: gigPrepPatchSchema,
    /** A SoundCloud/Mixcloud link for the shared tracklist; empty clears it. */
    mix_url: mixUrlSchema,
  })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, "Nothing to update");

/** Saving the post-set review: a 1–5 rating and notes (`PUT /api/gigs/[id]/review`); the gig moves to reviewed. */
export const reviewGigSchema = z
  .object({
    rating: z.number().int().min(1, "Rate the set 1 to 5").max(5, "Rate the set 1 to 5"),
    notes: z.string().trim().max(4000, "Keep the notes under 4000 characters").default(""),
  })
  .strict();

export type CreateGigInput = z.infer<typeof createGigSchema>;
export type ReviewGigInput = z.infer<typeof reviewGigSchema>;
export type UpdateGigInput = z.infer<typeof updateGigSchema>;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const hhmm = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 5) : null);

/** A `gigs` row (selected with `GIG_COLUMNS`) as the API returns it. */
export function toGig(row: Record<string, unknown>, sets: GigSet[] = []): Gig {
  const status = GIG_STATUSES.includes(row.status as GigStatus) ? (row.status as GigStatus) : "digging";
  const settings = row.brief_settings;
  return {
    id: String(row.id),
    name: text(row.name),
    brief: text(row.brief),
    brief_settings: settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {},
    gig_date: typeof row.gig_date === "string" && row.gig_date ? row.gig_date.slice(0, 10) : null,
    start_time: hhmm(row.start_time),
    end_time: hhmm(row.end_time),
    peak_time: hhmm(row.peak_time),
    timezone: typeof row.timezone === "string" && row.timezone ? row.timezone : null,
    venue_notes: text(row.venue_notes),
    vibe_notes: text(row.vibe_notes),
    status,
    prep: readPrep(row.prep),
    review: {
      rating: typeof row.review_rating === "number" && row.review_rating >= 1 && row.review_rating <= 5 ? row.review_rating : null,
      notes: text(row.review_notes),
      reviewed_at: typeof row.reviewed_at === "string" && row.reviewed_at ? row.reviewed_at : null,
    },
    mix_url: typeof row.mix_url === "string" && row.mix_url ? row.mix_url : null,
    created_at: text(row.created_at),
    updated_at: text(row.updated_at),
    sets,
  };
}

/** Today's `YYYY-MM-DD` in the viewer's time zone. */
export function localIsoDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Upcoming (today or later, soonest first, undated last) and past (most recent first). */
export function splitGigsByDate(gigs: Gig[], today: string): { upcoming: Gig[]; past: Gig[] } {
  const upcoming = gigs
    .filter((gig) => !gig.gig_date || gig.gig_date >= today)
    .sort((a, b) => (a.gig_date ?? "9999").localeCompare(b.gig_date ?? "9999") || b.created_at.localeCompare(a.created_at));
  const past = gigs
    .filter((gig) => gig.gig_date && gig.gig_date < today)
    .sort((a, b) => b.gig_date!.localeCompare(a.gig_date!));
  return { upcoming, past };
}

/** "Fri, Dec 11, 2026" (the viewer's locale); the date is shown as written, with no zone shift. */
export function formatGigDate(isoDate: string | null, locale?: string): string | null {
  if (!isoDate) return null;
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "22:00–02:00 · peak 00:30", or what's known of it. */
export function formatGigTimes(gig: Pick<Gig, "start_time" | "end_time" | "peak_time">): string | null {
  const span =
    gig.start_time && gig.end_time
      ? `${gig.start_time}–${gig.end_time}`
      : gig.start_time
        ? `from ${gig.start_time}`
        : gig.end_time
          ? `until ${gig.end_time}`
          : null;
  const peak = gig.peak_time ? `peak ${gig.peak_time}` : null;
  return [span, peak].filter(Boolean).join(" · ") || null;
}
