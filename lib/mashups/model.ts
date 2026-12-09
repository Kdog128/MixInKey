/**
 * Mashup finder shapes and Zod schemas (Phase 16). Client + server.
 *
 * A match is a candidate track for the other half of a mashup: a vocal for
 * the picked instrumental, or an instrumental for the picked vocal. An idea
 * is a saved pair, attached to a gig, a saved set, or both.
 *
 * Key exports: `Want`, `Part`, `PARTS`, `PART_LABEL`, `MashupTrack`,
 * `IdeaTrack`, `Version`, `BeatportLink`, `KeyFit`, `MashupMatch`,
 * `FindResult`, `MashupIdea`, `findSchema`, `saveIdeaSchema`, `storableImage`,
 * `IDEA_COLUMNS`, `toIdea`.
 */
import { z } from "zod";
import type { CompatibilityType } from "@/lib/camelot";

/** What the finder looks for: vocals for the picked instrumental, or the reverse. */
export type Want = "vocals" | "instrumentals";

/** What a track gives the mashup: a ready-made version, or the track itself. */
export const PARTS = ["acapella", "vocal_mix", "vocal_track", "instrumental", "tool", "dub", "instrumental_track"] as const;
export type Part = (typeof PARTS)[number];
/** Parts that are their own release ("Song (Acapella)"), found by title. */
export type VersionKind = Exclude<Part, "vocal_track" | "instrumental_track">;

export const PART_LABEL: Record<Part, string> = {
  acapella: "Acapella",
  vocal_mix: "Vocal mix",
  vocal_track: "Vocal track",
  instrumental: "Instrumental",
  tool: "Tool",
  dub: "Dub",
  instrumental_track: "Instrumental track",
};

export const VOCAL_PARTS: readonly Part[] = ["acapella", "vocal_mix", "vocal_track"];

export interface MashupTrack {
  spotify_id: string | null;
  title: string;
  artist: string;
  bpm: number | null;
  camelot: string | null;
  image: string | null;
}

/** A track in a saved idea, with the part it gives. */
export interface IdeaTrack extends MashupTrack {
  part: Part | null;
}

/** A version of a candidate's song, found on Spotify. */
export interface Version {
  kind: VersionKind;
  spotify_id: string;
  title: string;
  artist: string;
  url: string;
}

/** A Beatport search for one version of a song. */
export interface BeatportLink {
  kind: VersionKind;
  url: string;
}

/** How the vocal sits on the instrumental; `shift` pitches the vocal (key lock on). */
export interface KeyFit {
  type: CompatibilityType;
  label: string;
  /** 0–100, after the shift's cost. */
  score: number;
  shift: { semitones: number; key: string } | null;
}

export interface MashupMatch {
  track: MashupTrack;
  /** The best part this candidate gives; null when unknown. */
  part: Part | null;
  versions: Version[];
  beatport: BeatportLink[];
  key: KeyFit;
  /** Candidate BPM − picked BPM. */
  bpm_gap: number;
  /** Genres both tracks share. */
  genres: string[];
  energy: number | null;
  /** 0–100: key fit, BPM, genre and energy. */
  score: number;
  /** "recs": the recommendation engine; "cache": your cache, one key shift away. */
  from: "recs" | "cache";
  reason: string;
}

export interface FindResult {
  want: Want;
  seed: MashupTrack & { energy: number | null; genres: string[] };
  matches: MashupMatch[];
  /** Things the DJ should know, e.g. why there are no matches. */
  notes: string[];
}

export interface MashupIdea {
  id: string;
  gig_id: string | null;
  setlist_id: string | null;
  /** Names of where it's saved, for the card. */
  gig_name: string | null;
  setlist_name: string | null;
  instrumental: IdeaTrack;
  vocal: IdeaTrack;
  /** Semitones for the vocal; null when none is needed. */
  key_shift: number | null;
  note: string;
  created_at: string;
}

const camelot = z.string().regex(/^(1[0-2]|[1-9])[AB]$/, "Camelot key, e.g. 8A");
const title = z.string().trim().min(1).max(300);
const bpm = z.number().positive().max(300);
const STORABLE_IMAGE = /^(https?:\/\/|\/)/;
/** Artwork: an http(s) URL or an app path (mock artwork). */
const image = z.string().max(2000).regex(STORABLE_IMAGE).nullable();

/** Artwork an idea can keep: http(s) or an app path, not an inline `data:` image. */
export const storableImage = (url: string | null | undefined) => (url && url.length <= 2000 && STORABLE_IMAGE.test(url) ? url : null);

export const findSchema = z
  .object({
    want: z.enum(["vocals", "instrumentals"]),
    seed: z
      .object({
        spotify_id: z.string().trim().min(1).max(64),
        title,
        artist: title,
        bpm,
        camelot,
        image: image.optional(),
        genres: z.array(z.string().trim().max(60)).max(20).optional(),
      })
      .strict(),
  })
  .strict();

const ideaTrackSchema = z
  .object({ spotify_id: z.string().max(64).nullable(), title, artist: title, bpm: bpm.nullable(), camelot: camelot.nullable(), image, part: z.enum(PARTS).nullable() })
  .strict();

export const saveIdeaSchema = z
  .object({
    gig_id: z.uuid().nullable().optional(),
    setlist_id: z.uuid().nullable().optional(),
    instrumental: ideaTrackSchema,
    vocal: ideaTrackSchema,
    key_shift: z.number().int().min(-6).max(6).refine((n) => n !== 0, "No shift is null, not 0").nullable(),
    note: z.string().trim().max(500).default(""),
  })
  .strict()
  .refine((idea) => idea.gig_id || idea.setlist_id, { message: "Pick a gig or a set to save it to", path: ["gig_id"] });

export type FindInput = z.infer<typeof findSchema>;
export type SaveIdeaInput = z.infer<typeof saveIdeaSchema>;

export const IDEA_COLUMNS = "id, gig_id, setlist_id, instrumental, vocal, key_shift, note, created_at";

function toIdeaTrack(value: unknown): IdeaTrack {
  const parsed = ideaTrackSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { spotify_id: null, title: String(v.title ?? "Unknown track"), artist: String(v.artist ?? ""), bpm: null, camelot: null, image: null, part: null };
}

/** A `mashup_ideas` row (selected with `IDEA_COLUMNS`) as the API returns it. */
export function toIdea(row: Record<string, unknown>, names: { gigs: Map<string, string>; sets: Map<string, string> }): MashupIdea {
  const gigId = (row.gig_id as string | null) ?? null;
  const setId = (row.setlist_id as string | null) ?? null;
  return {
    id: String(row.id),
    gig_id: gigId,
    setlist_id: setId,
    gig_name: gigId ? (names.gigs.get(gigId) ?? null) : null,
    setlist_name: setId ? (names.sets.get(setId) ?? null) : null,
    instrumental: toIdeaTrack(row.instrumental),
    vocal: toIdeaTrack(row.vocal),
    key_shift: typeof row.key_shift === "number" ? row.key_shift : null,
    note: typeof row.note === "string" ? row.note : "",
    created_at: String(row.created_at),
  };
}
