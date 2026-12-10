/**
 * The gig brief: the optional settings next to the plain-English brief
 * (Krate's GigSettings plus the popularity value and "tracks I already
 * want"), their Zod schema, the composer's chips and example briefs, Krate's
 * auto-title, and the settings summary line. Pure; client and server.
 *
 * Stored in `gigs.brief_settings` (`lib/gigs/model.ts` validates it with
 * `briefSettingsSchema`). Read by the research prompts (`prompts.ts`), the
 * brief cache hash (`cache.ts`) and the composer UI.
 *
 * Key exports: `briefSettingsSchema`, `BriefSettings`, `WantedTrack`,
 * `THEMES`, `CROWD_TYPES`, `GENRE_CHIPS`, `EXAMPLE_BRIEFS`, `autoTitle`,
 * `settingsSummary`, `popularityLabel`, `DEFAULT_POPULARITY`, `MIN_BRIEF`,
 * `canResearch`, `cancelsBriefSubmit`.
 */
import { z } from "zod";

/** Krate's theme chips. */
export const THEMES = [
  "Halloween", "New Year's Eve", "Christmas", "Pride", "Fourth of July", "Valentine's", "St. Patrick's",
  "Birthday", "Y2K", "80s", "90s", "Throwback", "Summer", "No theme",
] as const;

/** Krate's crowd types. */
export const CROWD_TYPES = [
  "House party", "Club", "Festival", "Wedding", "Corporate", "Bar / lounge", "College", "Rooftop / day party",
] as const;

/**
 * Krate's 18 genre chips, plus Deep House and UK Garage (DJ KYN plays house,
 * UK garage and Afro house; Krate's list had no UKG chip).
 */
export const GENRE_CHIPS = [
  "House", "Deep House", "Tech House", "UK Garage", "Afro House", "Big Room", "Electro House", "Progressive",
  "Bass House", "Future House", "Trap", "Dubstep", "Drum & Bass", "Disco / Nu-Disco", "Hip-Hop Edits",
  "Pop Remixes", "Latin", "Techno", "Trance", "Classics",
] as const;

/** Underground (0) … mainstream (100); the middle when unset. */
export const DEFAULT_POPULARITY = 50;

/** The shortest brief research reads, in characters. */
export const MIN_BRIEF = 5;

/** Whether research can run for a gig: a brief of a few words, or tracks it already wants (`startResearch` and the Build button agree). */
export const canResearch = (brief: string, settings: Pick<BriefSettings, "wanted">) => brief.trim().length >= MIN_BRIEF || (settings.wanted?.length ?? 0) > 0;

const wantedTrackSchema = z.object({
  spotify_id: z.string().trim().min(1).max(64).nullable().optional(),
  title: z.string().trim().min(1).max(200),
  artist: z.string().trim().min(1).max(200),
  mix: z.string().trim().max(120).nullable().optional(),
});

const int = (min: number, max: number) => z.number().int().min(min).max(max);

export const briefSettingsSchema = z
  .object({
    theme: z.string().trim().max(60),
    ageMin: int(18, 60),
    ageMax: int(18, 60),
    crowdType: z.string().trim().max(40),
    decadeMin: int(1950, 2020).multipleOf(10),
    decadeMax: int(1950, 2020).multipleOf(10),
    genres: z.array(z.string().trim().min(1).max(40)).max(20),
    energyMin: int(1, 10),
    energyMax: int(1, 10),
    /** 0 underground … 100 mainstream. */
    popularity: int(0, 100),
    /** "Tracks I already want": researched first, kept in the pool. */
    wanted: z.array(wantedTrackSchema).max(15),
    /** Answers from the seed-one-track flow (`vibe.ts`), by question id. */
    vibe: z.record(z.string().max(30), z.string().max(30)),
  })
  .partial()
  .strict()
  .refine((s) => s.ageMin == null || s.ageMax == null || s.ageMin <= s.ageMax, "ageMin must not exceed ageMax")
  .refine((s) => s.decadeMin == null || s.decadeMax == null || s.decadeMin <= s.decadeMax, "decadeMin must not exceed decadeMax")
  .refine((s) => s.energyMin == null || s.energyMax == null || s.energyMin <= s.energyMax, "energyMin must not exceed energyMax");

export type BriefSettings = z.infer<typeof briefSettingsSchema>;
export type WantedTrack = z.infer<typeof wantedTrackSchema>;

/** Settings from a stored `brief_settings` value; unknown or invalid keys are dropped, not fatal. */
export function readBriefSettings(value: unknown): BriefSettings {
  const parsed = briefSettingsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  if (!value || typeof value !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (briefSettingsSchema.safeParse({ [key]: field }).success) out[key] = field;
  }
  return out as BriefSettings;
}

export const EXAMPLE_BRIEFS = [
  {
    id: "halloween",
    label: "Halloween",
    brief:
      "I'm DJing a Halloween house party this Saturday for an EDM crowd. I want Halloween-themed tracks, EDM throwbacks, and big old-school house party energy — think Project X. Include Thriller and Ghostbusters (ideally house/EDM edits), Heads Will Roll (A-Trak remix), Reload, Five More Hours, and Take Over Control.",
    settings: { theme: "Halloween", crowdType: "House party" } satisfies BriefSettings,
  },
  {
    id: "fourth-of-july",
    label: "Fourth of July",
    brief:
      "Fourth of July backyard party, about 120 people, all ages but mostly late 20s. Feel-good house and disco edits of American classics in the afternoon, bigger vocal house and a few crowd-pleaser remixes when the fireworks start.",
    settings: { theme: "Fourth of July", crowdType: "House party", popularity: 70 } satisfies BriefSettings,
  },
  {
    id: "rooftop",
    label: "Rooftop day party",
    brief:
      "Rooftop day party in San Francisco, 2pm to sunset. Starts deep and soulful, Afro house and organic grooves through golden hour, then UK garage and vocal house to finish. Nothing too heavy until the last hour.",
    settings: {
      crowdType: "Rooftop / day party",
      genres: ["Afro House", "Deep House", "UK Garage"],
      energyMin: 4,
      energyMax: 8,
      popularity: 40,
    } satisfies BriefSettings,
  },
] as const;

const MAX_TITLE = 60;

/**
 * Whether a key press in the brief's "Tracks I already want" search must have
 * its default cancelled: Enter there picks a track, and must never submit the
 * brief, which creates the gig and starts paid research. Only Enter in the
 * text field submits a form; Enter on a result or the Clear button activates
 * that button, and an input method's composing Enter is the IME's, so both
 * are left alone.
 */
export const cancelsBriefSubmit = (event: { key: string; isComposing?: boolean; inTextField: boolean }): boolean =>
  event.key === "Enter" && !event.isComposing && event.inTextField;

/** Cuts at the last word boundary at or before `max` characters (Krate cut mid-word). */
function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s,;:—-]+$/, "");
}

/**
 * Krate's auto-title for a gig with no name: the brief's first sentence
 * without a leading "I'm DJing a …" or a trailing " for …"; else "{theme}
 * gig"; else the brief's start, cut at a word boundary.
 */
export function autoTitle(brief: string, theme?: string | null): string {
  const first = brief.trim().split(/[.!?\n]/)[0]?.trim() ?? "";
  const core = first
    .replace(/^i'?m\s+(djing|playing|doing)\s+(a|an|the)\s+/i, "")
    .replace(/\s+for\s+.*$/i, "")
    .trim();
  const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  if (core.length >= 4 && core.length <= MAX_TITLE) return capitalise(core);
  const cleanTheme = theme?.trim();
  if (cleanTheme && cleanTheme !== "No theme") return `${cleanTheme} gig`;
  return capitalise(cutAtWord(core || brief.trim(), MAX_TITLE)) || "New gig";
}

export function popularityLabel(popularity: number = DEFAULT_POPULARITY): string {
  if (popularity <= 20) return "Deep underground";
  if (popularity <= 40) return "Leaning underground";
  if (popularity < 60) return "Balanced";
  if (popularity < 80) return "Leaning mainstream";
  return "Mainstream";
}

/** Krate's one-line summary ("HALLOWEEN · HOUSE PARTY · 18–35 · 3 GENRES · E4–9"), plus popularity; "none set" when empty. */
export function settingsSummary(settings: BriefSettings): string {
  const parts = [
    settings.theme && settings.theme !== "No theme" ? settings.theme : null,
    settings.crowdType ?? null,
    settings.ageMin != null || settings.ageMax != null
      ? `${settings.ageMin ?? 18}–${settings.ageMax ?? 60}${(settings.ageMax ?? 60) >= 60 ? "+" : ""}`
      : null,
    settings.decadeMin != null || settings.decadeMax != null
      ? `${String(settings.decadeMin ?? 1970).slice(2)}s–${String(settings.decadeMax ?? 2020).slice(2)}s`
      : null,
    settings.genres?.length ? `${settings.genres.length} genre${settings.genres.length === 1 ? "" : "s"}` : null,
    settings.energyMin != null || settings.energyMax != null ? `E${settings.energyMin ?? 1}–${settings.energyMax ?? 10}` : null,
    settings.popularity != null ? popularityLabel(settings.popularity) : null,
    settings.wanted?.length ? `${settings.wanted.length} wanted` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "none set";
}
