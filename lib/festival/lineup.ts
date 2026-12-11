/**
 * Festival lineups from free text (Festival Match, brief Phase 7 item 5).
 * Pure; client and server.
 *
 * `parseLineup` reads what a DJ pastes from a festival site or poster:
 * - acts are separated by new lines, commas, semicolons, bullets (• · ● ▪ |)
 *   and spaced slashes (" / ") — not inside brackets ("Bicep (live, UK)" is
 *   one act);
 * - one act can be several artists: "A b2b B" (also b3b/b4b), "A vs B",
 *   "A x B" (lower-case x only) — each side is scored, the act keeps its
 *   billing;
 * - "&" never splits an act: duos and crews are billed with it ("Tiller &
 *   Rook", "Chloé Caillet & Friends"), as Spotify lists them. When the whole
 *   name means nothing, scoring tries each side (`ampersandSides`, which
 *   leaves out "Friends", "Guests" …);
 * - "A presents B" is scored as A;
 * - set times ("22:00–23:30", "10pm", "(11:30 PM)"), bracketed notes
 *   ("(live)", "[AUS]"), trailing "live" / "DJ set" / "all night long" and
 *   numbering are stripped;
 * - header lines set the day and stage of the acts below them instead of
 *   becoming acts: weekdays and dates ("FRIDAY", "Sat 12 July", "12/07/2026",
 *   "2026-07-12", "13.07."), "Day 1",
 *   stage names ("Main Stage", "Stage 2", "The Arena", "Garden Tent"), a
 *   date and a stage together ("12/07/2026 — Main Stage"), and
 *   "Main Stage: A, B" carries its acts on the same line; filler ("Line-up",
 *   "Festival 2026", "+ many more", "TBA", "Phase 2") is dropped;
 * - acts are deduped by folded name (case, accents, punctuation), first
 *   billing wins; at most `MAX_ACTS` (the rest are counted in `truncated`).
 *
 * `parseAct` cleans one billing the same way (used for lineups Perplexity
 * reads off a festival page). Key exports: `parseLineup`, `parseAct`,
 * `ampersandSides`, `actKey`, `LineupAct`, `Lineup`, `MAX_ACTS`,
 * `MAX_LINEUP_CHARS`.
 */
import { foldText } from "@/lib/dig/text";

export const MAX_ACTS = 150;
export const MAX_LINEUP_CHARS = 20_000;
const MAX_NAME = 80;

export interface LineupAct {
  /** The billing as shown: "Amani Sol b2b Zuri Nkosana". */
  name: string;
  /** Who plays: one artist, or each side of a b2b / vs / x. */
  artists: string[];
  day: string | null;
  stage: string | null;
}

export interface Lineup {
  acts: LineupAct[];
  /** Acts past `MAX_ACTS`, left out. */
  truncated: number;
}

/** Dedupe key of an act. */
export const actKey = (act: Pick<LineupAct, "name">) => foldText(act.name);

const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
/** A numeric date: 12/07/2026, 12.07.26, 12.07., 12-07, 2026-07-12. */
const NUMERIC_DATE = String.raw`(?:\d{1,2}[./-]\d{1,2}(?:[./-](?:\d{2,4})?)?|\d{4}-\d{1,2}-\d{1,2})`;
const DAY_RE = new RegExp(`^(?:(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|rday|urday)?\\.?)(?:,?\\s+(?:${NUMERIC_DATE}|\\d{1,2}(?:st|nd|rd|th)?(?:\\s+(?:${MONTH})\\.?)?|(?:${MONTH})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?)(?:,?\\s+\\d{4})?)?$`, "i");
const DATE_RE = new RegExp(`^(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTH})\\.?|(?:${MONTH})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|${NUMERIC_DATE})(?:,?\\s+\\d{4})?$`, "i");
const NUMBERED_DAY_RE = /^(?:day|night|weekend)\s+(?:\d+|one|two|three|four|five)$/i;
const STAGE_WORDS = "stage|arena|tent|room|terrace|garden|yard|dome|hangar|ballroom|courtyard";
const STAGE_RE = new RegExp(`^(?:(?:[\\p{L}\\d'’.-]+\\s+){0,3}(?:${STAGE_WORDS})|stage\\s+[\\p{L}\\d]+)$`, "iu");
const SET_NOTES = "live|dj set|live set|hybrid(?: set)?|a\\/v(?: show)?|av show|all night long|extended set|open to close|sunrise set|sunset set|back to back";
const FILLER_RE = new RegExp(
  String.raw`\b(?:festival|fest|weekender|line[- ]?up|set times|timetable|tickets?|announcement|phase\s+\d+|headliners?|presale)\b|^(?:\+|and|plus)?\s*(?:many\s+)?more(?:\s+(?:tba|to\s+be\s+announced))?$|^(?:tba|tbc|to be announced|special guests?|more to be announced|and|plus|${SET_NOTES})$`,
  "i"
);

const AMPM = String.raw`\s*(?:am|pm|a\.m\.|p\.m\.)`;
/** A clock time that can't be part of a name: "22:00", "10.30pm", "22h00", "10pm". */
const CLOCK = String.raw`\d{1,2}(?:[:.h]\d{2}(?:${AMPM})?|${AMPM})`;
const LOOSE = String.raw`\d{1,2}(?:[:.h]\d{2})?(?:${AMPM})?`;
const SEP = String.raw`\s*(?:[-–—~]|to|till|until)\s*`;
const TIME_RANGE_RE = new RegExp(String.raw`\b(?:${CLOCK}${SEP}${LOOSE}|${LOOSE}${SEP}${CLOCK})(?=\W|$)`, "gi");
const CLOCK_RE = new RegExp(String.raw`\b${CLOCK}(?=\W|$)`, "gi");
const BRACKET_B2B_RE = /[([]\s*((?:b[2-4]b|vs\.?|versus|x)\s+[^)\]]+)[)\]]/gi;
const BRACKETS_RE = /\s*[([][^)\]]*[)\]]/g;
const SET_NOTE_RE = new RegExp(String.raw`\s+(?:[-–—]\s*)?(?:${SET_NOTES})$`, "i");
const BULLET_RE = /^\s*(?:[-–—*•·●▪◦►▸>]+|\d{1,3}[.)])\s*/;
const SPLIT_RE = /\s*(?:[,;|•·●▪]|\s\/\s|\s+[-–—]\s+(?=\S))\s*/g;
/** A closed bracket on one line: "(live, UK)", "[b2b Mo, Rina]". */
const CLOSED_BRACKET_RE = /[([][^)\]]*[)\]]/g;

/** Splits a line into billings on separators outside closed brackets ("Bicep (live, UK), Floating Points" → 2). */
function splitBillings(line: string): string[] {
  const protectedSpans = [...line.matchAll(CLOSED_BRACKET_RE)].map((m) => [m.index, m.index + m[0].length] as const);
  const inside = (at: number) => protectedSpans.some(([from, to]) => at > from && at < to);
  const parts: string[] = [];
  let start = 0;
  for (const m of line.matchAll(SPLIT_RE)) {
    const separator = m.index + m[0].search(/\S/);
    if (inside(separator)) continue;
    parts.push(line.slice(start, m.index));
    start = m.index + m[0].length;
  }
  parts.push(line.slice(start));
  return parts;
}
/** b2b / vs (any case) split an act; "x" only in lower case ("Malcolm X" stays whole). */
const BILLING_SPLIT_RE = /\s+(?:b[2-4]b|vs\.?|versus)\s+/i;
const X_SPLIT_RE = /\s+x\s+/;
const PRESENTS_RE = /\s+(?:presents|pres\.)\s+.*$/i;
const EDGE_RE = /^[\s\-–—:*"'“”‘’,]+|[\s\-–—:*"'“”‘’,]+$/g;
const SIDE_STOP = new Set(["friends", "guests", "special guests", "family", "band", "orchestra", "co", "company", "crew", "more", "others", "the band"]);

const titleCase = (text: string) => (text === text.toUpperCase() ? text.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, s: string, c: string) => s + c.toUpperCase()) : text);

function stripTimes(text: string): string {
  return text.replace(TIME_RANGE_RE, " ").replace(CLOCK_RE, " ").replace(/\s{2,}/g, " ");
}

const clean = (text: string) => text.replace(EDGE_RE, "").replace(/\s{2,}/g, " ").trim();

function isDay(part: string): boolean {
  return DAY_RE.test(part) || DATE_RE.test(part) || NUMBERED_DAY_RE.test(part);
}

const isStage = (part: string) => STAGE_RE.test(part);

/**
 * A dated header split only on spaced dashes and pipes, so the date's own
 * "/", "." or "-" stay whole ("12/07/2026 — Main Stage", "Main Stage | 12.07."):
 * one day, the rest stages or filler. Null otherwise.
 */
function datedHeader(line: string): { day: string; stage: string | null } | null {
  const parts = line.split(/\s+[-–—]\s+|\s*[|·]\s*/).map(clean).filter(Boolean);
  const days = parts.filter(isDay);
  if (parts.length < 2 || days.length !== 1) return null;
  const rest = parts.filter((part) => part !== days[0]);
  if (!rest.every((part) => isStage(part) || FILLER_RE.test(part))) return null;
  return { day: titleCase(days[0]), stage: rest.filter(isStage).map(titleCase)[0] ?? null };
}

/** A whole-line date, or a date with a stage. */
const datedLine = (line: string) => (!line ? null : isDay(line) ? { day: titleCase(line), stage: null } : datedHeader(line));

/** A header line's day and stage ("FRIDAY — Main Stage"), or null when the line holds acts. */
function header(line: string): { day: string | null; stage: string | null } | null {
  // A whole-line date ("12/07/2026", "Sat 12.07.") or a dated stage, before the separators below split the date apart.
  const dated = datedLine(line);
  if (dated) return dated;
  const parts = line.split(/\s+[-–—]\s+|\s*[|/:,·]\s*/).map(clean).filter(Boolean);
  if (parts.length === 0) return null;
  let day: string | null = null;
  let stage: string | null = null;
  for (const part of parts) {
    if (isDay(part)) day = day ? `${day} ${titleCase(part)}` : titleCase(part);
    else if (isStage(part)) stage = titleCase(part);
    else if (!FILLER_RE.test(part)) return null;
  }
  return { day, stage };
}

/** One billing, cleaned and split into the artists who play; null when nothing's left. */
export function parseAct(raw: string, where: { day?: string | null; stage?: string | null } = {}): LineupAct | null {
  let text = stripTimes(raw.replace(BULLET_RE, "")).replace(BRACKET_B2B_RE, " $1").replace(BRACKETS_RE, "");
  text = clean(text);
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = clean(text.replace(SET_NOTE_RE, ""));
  }
  if (!text || !/\p{L}/u.test(text) || FILLER_RE.test(text) || isDay(text)) return null;
  const name = text.slice(0, MAX_NAME).trim();
  const split = name.split(BILLING_SPLIT_RE).flatMap((side) => side.split(X_SPLIT_RE));
  const artists = [...new Map(split.map((a) => clean(a.replace(PRESENTS_RE, ""))).filter((a) => /\p{L}/u.test(a)).map((a) => [foldText(a), a])).values()];
  if (artists.length === 0) return null;
  return { name, artists, day: where.day ?? null, stage: where.stage ?? null };
}

/** The two sides of an "&" billing worth scoring on their own ("Kayla Strand & Friends" → ["Kayla Strand"]). */
export function ampersandSides(artist: string): string[] {
  if (!artist.includes("&")) return [];
  return artist
    .split(/\s*&\s*/)
    .map(clean)
    .filter((side) => side && !SIDE_STOP.has(side.toLowerCase()) && /\p{L}/u.test(side));
}

/** Every act in a pasted lineup, in billing order (see the module comment for the rules). */
export function parseLineup(text: string): Lineup {
  const acts: LineupAct[] = [];
  const seen = new Set<string>();
  let truncated = 0;
  let day: string | null = null;
  let stage: string | null = null;

  for (const rawLine of text.slice(0, MAX_LINEUP_CHARS).split(/\r?\n/)) {
    const typed = clean(rawLine);
    const bare = clean(rawLine.replace(BULLET_RE, ""));
    // A date line, or a date with a stage, checked before set times are stripped ("12.07." reads like 12:07),
    // and as typed before the bullet (a leading "13.07." is a date, not item 13).
    const dated = datedLine(typed) ?? datedLine(bare);
    if (dated) {
      [day, stage] = [dated.day, dated.stage];
      continue;
    }
    // The same for a dated header before a colon ("13.07. — Garden: A, B"): its acts follow on the line.
    const datedColon = /^([^:]{1,40}):\s*(.+)$/.exec(typed);
    const datedWhere = datedColon ? datedLine(datedColon[1]) : null;
    if (datedColon && datedWhere) [day, stage] = [datedWhere.day, datedWhere.stage];
    let line = clean(stripTimes(datedColon && datedWhere ? datedColon[2] : bare));
    if (!line) continue;
    // "Main Stage: A, B" / "Friday: A, B" — a header before the colon.
    const colon = datedWhere ? null : /^([^:]{1,40}):\s*(.+)$/.exec(line);
    const where = datedWhere ? null : header(colon ? colon[1] : line);
    if (where) {
      // A new day starts over on stages; a stage line keeps the day.
      if (where.day) [day, stage] = [where.day, where.stage];
      else if (where.stage) stage = where.stage;
      if (!colon) continue;
      line = colon[2];
    }
    for (const part of splitBillings(line)) {
      const act = parseAct(part, { day, stage });
      if (!act) continue;
      const key = actKey(act);
      if (seen.has(key)) continue;
      seen.add(key);
      if (acts.length >= MAX_ACTS) truncated++;
      else acts.push(act);
    }
  }
  return { acts, truncated };
}
