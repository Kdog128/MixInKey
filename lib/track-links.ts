/**
 * SoundCloud and Hypeddit link-outs: where a DJ can listen to (or grab, on
 * the artist's own terms) a track that research found on those sites. Link
 * out only — MixInKey never downloads or proxies anything from them. Pure;
 * client and server.
 *
 * Links come from a track's web `sources` (Dig research cites the pages it
 * used; `lib/dig/candidates.ts` keeps these pages when it trims a
 * candidate's sources). Every URL is checked again when it's read, so
 * nothing but a SoundCloud or Hypeddit page ever becomes a link:
 *
 * - hosts, exactly: `soundcloud.com`, `www.soundcloud.com`,
 *   `m.soundcloud.com`, `on.soundcloud.com` (share links),
 *   `hypeddit.com`, `www.hypeddit.com` — never a look-alike
 *   (`soundcloud.com.evil.io`, `evilsoundcloud.com`), a login in the URL
 *   (`https://soundcloud.com@evil.io`), a port, or a non-web scheme;
 * - http is upgraded to https and the fragment dropped; a bare home page
 *   isn't a track, so a path is required.
 *
 * Used by Dig research (`lib/dig/candidates.ts`), the link-out icons
 * (`components/track-links.tsx`) on pool and bench rows, Set Planner rows of
 * a gig's set, the review's transitions and the shared pool page. Key
 * exports: `LINK_OUT_SERVICES`, `LinkOutService`, `TrackLinks`,
 * `LINK_OUT_LABELS`, `linkOut`, `trackLinks`, `hasLinks`, `linkIndex`,
 * `keepLinkOuts`.
 */

export const LINK_OUT_SERVICES = ["soundcloud", "hypeddit"] as const;
export type LinkOutService = (typeof LINK_OUT_SERVICES)[number];

/** At most one page per service. */
export type TrackLinks = Partial<Record<LinkOutService, string>>;

export const LINK_OUT_LABELS: Record<LinkOutService, string> = { soundcloud: "SoundCloud", hypeddit: "Hypeddit" };

const HOSTS: Readonly<Record<string, LinkOutService>> = {
  "soundcloud.com": "soundcloud",
  "www.soundcloud.com": "soundcloud",
  "m.soundcloud.com": "soundcloud",
  "on.soundcloud.com": "soundcloud",
  "hypeddit.com": "hypeddit",
  "www.hypeddit.com": "hypeddit",
};

const MAX_URL_LENGTH = 500;

/** A SoundCloud or Hypeddit page as a safe https link, or null for anything else. */
export function linkOut(value: unknown): { service: LinkOutService; url: string } | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > MAX_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const service = Object.hasOwn(HOSTS, url.hostname) ? HOSTS[url.hostname] : undefined;
  if (!service || url.pathname.replace(/\/+$/, "") === "") return null;
  url.protocol = "https:";
  url.hash = "";
  return { service, url: url.href };
}

const urlOf = (source: unknown) => (source && typeof source === "object" ? (source as { url?: unknown }).url : null);

/** The first SoundCloud and Hypeddit page among a track's sources (any `[{ url }]` list). */
export function trackLinks(sources: unknown): TrackLinks {
  const links: TrackLinks = {};
  if (!Array.isArray(sources)) return links;
  for (const source of sources) {
    const found = linkOut(urlOf(source));
    if (found && !links[found.service]) links[found.service] = found.url;
  }
  return links;
}

export const hasLinks = (links: TrackLinks): boolean => LINK_OUT_SERVICES.some((service) => links[service]);

/** Links by Spotify id for the rows that have any (a gig's pool and bench, earlier rows win). */
export function linkIndex(rows: Iterable<{ spotify_id?: string | null; sources?: unknown }>): Map<string, TrackLinks> {
  const index = new Map<string, TrackLinks>();
  for (const row of rows) {
    if (!row.spotify_id || index.has(row.spotify_id)) continue;
    const links = trackLinks(row.sources);
    if (hasLinks(links)) index.set(row.spotify_id, links);
  }
  return index;
}

/**
 * At most `max` sources in their order, keeping the first SoundCloud and the
 * first Hypeddit page even when they come last (research trims the pages it
 * cites; these are the ones a DJ can listen on).
 */
export function keepLinkOuts<T extends { url: string }>(sources: readonly T[], max: number): T[] {
  const kept = new Set<T>();
  const seen = new Set<LinkOutService>();
  for (const source of sources) {
    const service = linkOut(source.url)?.service;
    if (service && !seen.has(service) && kept.size < max) {
      seen.add(service);
      kept.add(source);
    }
  }
  for (const source of sources) {
    if (kept.size >= max) break;
    kept.add(source);
  }
  return sources.filter((source) => kept.has(source));
}
