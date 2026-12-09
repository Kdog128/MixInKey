/**
 * Festival pages for Festival Match: which URLs we'll research, the one
 * Perplexity search that reads a lineup off the public web, and reading its
 * answer back into acts. Pure; the server runs the search (`store.ts`).
 *
 * MixInKey never fetches the page itself. Perplexity's web search reads the
 * festival's public pages (its own site, public announcements, listings
 * like Resident Advisor); the prompt forbids logging in, and URLs on sites
 * that wall their pages behind a login (`LOGIN_WALLED_HOSTS`: Facebook,
 * Instagram, Threads, X) are refused up front with "paste the lineup
 * instead".
 *
 * `checkFestivalUrl` accepts http(s) URLs with a public host name — no
 * credentials, no IP addresses, no localhost / `.local` / `.internal` — at
 * most `MAX_URL_LENGTH` characters, and gives the cache key: lower-case
 * host without "www.", the path without a trailing slash, the query minus
 * tracking parameters (`utm_*`, `fbclid`, `gclid`, `ref`), no fragment.
 *
 * Key exports: `checkFestivalUrl`, `festivalSearch`, `readFestivalAnswer`,
 * `FestivalPage`, `FESTIVAL_PROMPT_MARKER`, `LOGIN_WALLED_HOSTS`,
 * `MAX_URL_LENGTH`.
 */
import type { PerplexitySearch } from "@/lib/dig/perplexity";
import { actKey, MAX_ACTS, parseAct, type LineupAct } from "@/lib/festival/lineup";

export const MAX_URL_LENGTH = 500;
export const LOGIN_WALLED_HOSTS = ["facebook.com", "fb.com", "fb.me", "instagram.com", "threads.net", "x.com", "twitter.com"];
/** The first line of the search prompt (mock mode's Perplexity fixture answers it with a lineup). */
export const FESTIVAL_PROMPT_MARKER = "Festival lineup lookup";

const TRACKING = /^(?:utm_[a-z]+|fbclid|gclid|mc_[a-z]+|ref|ref_src)$/i;
const PRIVATE_HOST = /^(?:localhost|.*\.(?:local|localhost|internal|lan|home|test|invalid|example))$/i;
const IP_HOST = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;

export type UrlCheck = { ok: true; url: string; key: string } | { ok: false; error: string };

export function checkFestivalUrl(raw: string): UrlCheck {
  const text = raw.trim();
  const invalid = { ok: false as const, error: "That doesn't look like a festival page. Paste its full address, starting with https://." };
  if (!text || text.length > MAX_URL_LENGTH) return invalid;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return invalid;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return invalid;
  if (url.username || url.password) return { ok: false, error: "Leave usernames and passwords out of the address." };
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (IP_HOST.test(host) || PRIVATE_HOST.test(host) || !host.includes(".")) return { ok: false, error: "That address isn't a public web page." };
  const bare = host.replace(/^(?:www|m|web)\./, "");
  if (LOGIN_WALLED_HOSTS.some((walled) => bare === walled || bare.endsWith(`.${walled}`))) {
    return { ok: false, error: "That site only shows its pages after you log in, and MixInKey never logs in anywhere. Paste the lineup instead." };
  }
  const query = [...url.searchParams].filter(([name]) => !TRACKING.test(name)).sort(([a], [b]) => a.localeCompare(b));
  const search = query.length ? `?${new URLSearchParams(query)}` : "";
  const path = url.pathname.replace(/\/+$/, "");
  url.hash = "";
  if (url.toString().length > MAX_URL_LENGTH) return invalid;
  return { ok: true, url: url.toString(), key: `${bare}${path}${search}` };
}

const SCHEMA = {
  type: "object",
  properties: {
    festival: {
      type: "object",
      properties: { name: { type: ["string", "null"] }, dates: { type: ["string", "null"] }, location: { type: ["string", "null"] } },
      required: ["name", "dates", "location"],
    },
    acts: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, day: { type: ["string", "null"] }, stage: { type: ["string", "null"] } },
        required: ["name", "day", "stage"],
      },
    },
    notes: { type: "string" },
  },
  required: ["festival", "acts", "notes"],
};

/** The one search that reads a festival page's lineup. */
export function festivalSearch(url: string): PerplexitySearch {
  return {
    system:
      "You research music festival lineups for a DJ. Use only publicly available pages: the festival's own site, its public lineup announcements, and public listings such as Resident Advisor. Never log in, and never use pages that need an account or a paywall. Report only acts the festival itself has announced for this edition; never guess or pad the list. If no published lineup can be found, return an empty acts list and say why in notes.",
    user: [
      FESTIVAL_PROMPT_MARKER,
      `Page: ${url}`,
      "",
      `Return the festival's name, dates and location, and every act on its published lineup (at most ${MAX_ACTS}), in billing order, each with its day and stage when they're listed (else null).`,
      "Write each act as billed: keep b2b and duo billings together (\"A b2b B\", \"A & B\"), and leave out set times, country codes and notes like \"(live)\".",
    ].join("\n"),
    schema: SCHEMA,
    schemaName: "festival_lineup",
    maxTokens: 6000,
  };
}

export interface FestivalPage {
  name: string | null;
  dates: string | null;
  location: string | null;
  acts: LineupAct[];
  truncated: number;
  notes: string | null;
  /** Pages the search used. */
  sources: string[];
}

const text = (value: unknown, max = 200): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The lineup in a search answer: acts cleaned like pasted ones (`parseAct`), deduped, at most `MAX_ACTS`. */
export function readFestivalAnswer(data: unknown, citations: readonly string[] = []): FestivalPage {
  const answer = record(data);
  const festival = record(answer.festival);
  const acts: LineupAct[] = [];
  const seen = new Set<string>();
  let truncated = 0;
  for (const item of Array.isArray(answer.acts) ? answer.acts : []) {
    const raw = record(item);
    const name = text(raw.name, 120);
    const act = name && parseAct(name, { day: text(raw.day, 60), stage: text(raw.stage, 60) });
    if (!act || seen.has(actKey(act))) continue;
    seen.add(actKey(act));
    if (acts.length >= MAX_ACTS) truncated++;
    else acts.push(act);
  }
  return {
    name: text(festival.name),
    dates: text(festival.dates, 80),
    location: text(festival.location, 120),
    acts,
    truncated,
    notes: text(answer.notes, 500),
    sources: citations.filter((url) => /^https?:\/\//.test(url)).slice(0, 8),
  };
}
