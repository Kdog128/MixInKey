/**
 * Venue profile → brief and recommendation context (pure).
 *
 * - `briefFromVenue`: the opening of a Dig brief for a gig at the venue (the
 *   room, the crowd, the usual hours, when and at what tempo it peaks, what
 *   works, what got iced), for the DJ to edit.
 * - `venueBriefSentences`: the same opening as sentences, the room first.
 * - `briefWithVenue` / `hasVenueOpening`: that opening put in front of the
 *   gig's brief within the brief's 4,000 characters, and whether it's there.
 * - `orderForVenue`: applies a venue's profile to recommendations from
 *   `lib/recs` without changing the engine: tracks iced at the venue go, and
 *   tracks in the room's peak BPM range come first (stable otherwise).
 *
 * Used by `components/venues/*`. Key exports: `briefFromVenue`,
 * `venueBriefSentences`, `briefWithVenue`, `hasVenueOpening`, `orderForVenue`.
 */
import { trackKey } from "@/lib/recs/normalize";
import type { Venue, VenueProfile } from "@/lib/venues/model";

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** The opening's sentences, the room first (its name, city, size), then whatever else is known. */
export function venueBriefSentences(venue: Venue, profile: VenueProfile): string[] {
  const room = [venue.name, venue.city].filter(Boolean).join(", ");
  const lines = [
    `${room}${venue.room_size ? `, a room of about ${venue.room_size}` : ""}${venue.residency ? " (residency)" : ""}.`,
    venue.typical_crowd && `Crowd: ${venue.typical_crowd.replace(/\.$/, "")}.`,
    venue.usual_start && venue.usual_end && `Usual set: ${venue.usual_start}–${venue.usual_end}.`,
    (profile.peak_time || profile.peak_bpm) &&
      `Peaks${profile.peak_time ? ` around ${profile.peak_time}` : ""}${profile.peak_bpm ? ` at ${profile.peak_bpm.min}–${profile.peak_bpm.max} BPM` : ""}.`,
    profile.genres.length > 0 && `Works here: ${list(profile.genres)}.`,
    profile.works && `${profile.works.replace(/\.$/, "")}.`,
    profile.best_tracks.length > 0 && `Crowd favourites: ${list(profile.best_tracks.slice(0, 3).map((t) => `${t.artist} – ${t.title}`))}.`,
    profile.avoid && `Avoid: ${profile.avoid.replace(/\.$/, "")}.`,
    profile.iced.length > 0 && `Iced here before: ${list(profile.iced.slice(0, 3).map((t) => `${t.artist} – ${t.title}`))}.`,
  ];
  return lines.filter((line): line is string => Boolean(line));
}

export const briefFromVenue = (venue: Venue, profile: VenueProfile): string => venueBriefSentences(venue, profile).join(" ");

/** The gig brief's limit (`lib/gigs/model.ts`). */
const BRIEF_MAX = 4000;

/**
 * The gig's brief with the venue's opening in front, within the brief's
 * 4,000 characters: the DJ's own text stays whole and the opening is cut at a
 * sentence. Null when not even its first sentence fits.
 */
export function briefWithVenue(existing: string, opening: string[]): string | null {
  const own = existing.trim();
  const room = own ? BRIEF_MAX - own.length - 2 : BRIEF_MAX;
  let fitted = "";
  for (const sentence of opening) {
    const next = fitted ? `${fitted} ${sentence}` : sentence;
    if (next.length > room) break;
    fitted = next;
  }
  if (!fitted) return null;
  return own ? `${fitted}\n\n${own}` : fitted;
}

/**
 * Whether the brief already has the venue's opening: its whole room sentence
 * appears anywhere in it (even if the rest was cut to fit, or the DJ has since
 * written above it), so the card doesn't add it twice.
 */
export const hasVenueOpening = (brief: string, opening: string[]): boolean => opening.length > 0 && brief.includes(opening[0]);

/** Recommendations with the venue as context: iced tracks dropped, the room's peak tempo first. */
export function orderForVenue<T extends { name: string; artist: string; bpm: number | null }>(picks: T[], profile: VenueProfile): T[] {
  const iced = new Set(profile.iced.map((t) => trackKey(t.title, t.artist)));
  const range = profile.peak_bpm;
  const fits = (bpm: number | null) => range != null && bpm != null && bpm >= range.min - 1 && bpm <= range.max + 1;
  return picks
    .filter((p) => !iced.has(trackKey(p.name, p.artist)))
    .map((p, i) => ({ p, i, fit: fits(p.bpm) }))
    .sort((a, b) => Number(b.fit) - Number(a.fit) || a.i - b.i)
    .map(({ p }) => p);
}
