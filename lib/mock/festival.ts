/**
 * Festival Match fixtures for mock mode (Phase 7): the festival page every
 * lookup finds (Perplexity's answer to `festivalSearch`,
 * `lib/festival/research.ts`) and the example lineup the page offers. Acts
 * are the shared catalog's artists (`catalog.ts`) — so Last.fm, the demo
 * seed's played sets and the taste profile know them — plus three artists
 * nobody knows (Dig's invented tracks' artists), so every tier and the
 * "no data" case show up.
 *
 * A page address containing "no-lineup" answers an empty lineup with a note
 * (the not-found path).
 *
 * Used by `providers/perplexity.ts` and `app/api/festival`. Key exports:
 * `mockFestivalAnswer`, `MOCK_FESTIVAL`, `MOCK_FESTIVAL_EXAMPLE`.
 */
import { FESTIVAL_PROMPT_MARKER } from "@/lib/festival/research";

type Act = [name: string, day: string, stage: string];

const ACTS: Act[] = [
  ["Kayla Strand", "Friday", "Main Stage"],
  ["Dex Carrow b2b Shy Margate", "Friday", "Main Stage"],
  ["Amani Sol", "Friday", "Main Stage"],
  ["Zuri Nkosana", "Friday", "Garden"],
  ["Saffron Hill", "Friday", "Garden"],
  ["Nova Reyes", "Friday", "Garden"],
  ["Gloria Starling", "Saturday", "Main Stage"],
  ["Roller Union", "Saturday", "Main Stage"],
  ["Dolores Mirage", "Saturday", "Main Stage"],
  ["Tiller & Rook", "Saturday", "Warehouse"],
  ["Rina Okoro", "Saturday", "Warehouse"],
  ["Kaleo Drift", "Saturday", "Warehouse"],
  ["Paloma Ferro", "Sunday", "Terrace"],
  ["The Midnight Pagoda", "Sunday", "Terrace"],
  ["Nadia Brightwater & Friends", "Sunday", "Terrace"],
  ["The Basement Union", "Sunday", "Terrace"],
];

export const MOCK_FESTIVAL = {
  festival: { name: "Golden Hour Weekender 2026", dates: "10–12 July 2026", location: "Oakland, California" },
  acts: ACTS.map(([name, day, stage]) => ({ name, day, stage })),
  notes: "From the festival's lineup page and its Resident Advisor listing.",
};

/** Perplexity's answer to a festival lookup prompt, or null for any other prompt. */
export function mockFestivalAnswer(prompt: string): { answer: object; citations: string[] } | null {
  if (!new RegExp(`^${FESTIVAL_PROMPT_MARKER}$`, "m").test(prompt)) return null;
  const page = /^Page: (\S+)/m.exec(prompt)?.[1] ?? "https://goldenhourweekender.com/lineup";
  if (/no-lineup/i.test(page)) {
    return { answer: { festival: { name: null, dates: null, location: null }, acts: [], notes: "The page doesn't list a lineup yet." }, citations: [page] };
  }
  return { answer: MOCK_FESTIVAL, citations: [page, "https://ra.co/events/2026/golden-hour-weekender"] };
}

/** The example lineup in mock mode: a poster-style paste with days, stages, set times, b2b and "&". */
export const MOCK_FESTIVAL_EXAMPLE = `SUNBURST WEEKENDER 2026 — LINE-UP
FRIDAY
Main Stage
21:00 Kito Reyes
22:30 Amani Sol b2b Zuri Nkosana
00:00 Kayla Strand (live)
Garden Tent: Saffron Hill, Marlowe Vance, Nova Reyes
SATURDAY
Main Stage
Dex Carrow, Shy Margate, Odessa Kline
Disco Room
Roller Union • Dolores Mirage • The Midnight Pagoda
SUNDAY — Terrace
Hollis & Grey
Nadia Brightwater & Friends
Kaleo Drift
+ many more`;
