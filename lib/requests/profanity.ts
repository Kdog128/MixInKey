/**
 * A small profanity filter for what guests type on the request and party
 * pages, pure. No dependency: a short curated list and a normalizer that
 * sees through the usual disguises.
 *
 * Normalization (`normalizeForFilter`): lower case, accents stripped
 * (NFKD), look-alike digits and symbols read as letters (`0→o 1→i 3→e
 * 4→a 5→s 7→t @→a $→s !→i`) inside a word, while a symbol at its edge
 * stays punctuation ("fag!", "shit!!"). Matching is by whole word, so "class",
 * "Scunthorpe" or "assassin" pass; stretched words ("fuuuck") match once
 * squeezed, words spelled out with separators ("f.u.c.k", "f u c k") are
 * joined first, the list covers common suffixed forms ("…ing", "…er",
 * "…s"; only the plural for short stems that start ordinary words, so
 * "spicy" and "gooky" pass), and a handful of unmistakable stems match
 * anywhere ("fuckyou").
 *
 * Two tiers:
 * - `slur` — hate speech; blocked in every field, track titles too.
 * - `profanity` — swearing; blocked in what a guest writes (name, message)
 *   but not in a track's title or artist, because real releases have them
 *   and the DJ decides.
 *
 * Used by `lib/requests/store.ts` (the public guest routes). Key exports:
 * `checkText`, `isClean`, `normalizeForFilter`, `ProfanityTier`,
 * `PROFANITY_MESSAGE`.
 */

export type ProfanityTier = "slur" | "profanity";

/** What the guest sees; it doesn't repeat the word back. */
export const PROFANITY_MESSAGE = "Let's keep it friendly — try that without the strong language.";

// Whole words (each also with the usual suffixes), lower case.
const SLURS = ["nigger", "nigga", "faggot", "fag", "retard", "tranny", "kike", "spic", "chink", "wetback", "gook"];
const PROFANITY = [
  "fuck", "fucker", "motherfuck", "motherfucker", "fck", "fuk", "fvck", "phuck", "fuq", "shit", "bullshit", "bitch", "cunt", "asshole", "ass",
  "dick", "dickhead", "cock", "pussy", "bastard", "wanker", "twat", "prick", "slut", "whore", "piss", "bollocks", "douche", "jackass", "dipshit",
  "porn", "cum", "tits",
];
// Unmistakable even inside another word ("fuckyou", "xxniggerxx"); short or common stems never are ("Scunthorpe").
const INFIXES: [string, ProfanityTier][] = [["nigger", "slur"], ["faggot", "slur"], ["fuck", "profanity"], ["motherf", "profanity"]];

const SUFFIXES = ["", "s", "es", "ed", "er", "ers", "ing", "in", "y", "ey", "ies", "head", "face"];
// Short stems that start ordinary words ("spicy", "spiced", "gooky", "Fagin") take only the plural.
const PLURAL_ONLY = new Set(["spic", "gook", "fag", "kike"]);

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i", "|": "l", "+": "t" };

const squeeze = (word: string) => word.replace(/(.)\1+/g, "$1");

/** Lower case, accents stripped, look-alike digits and symbols read as letters. */
export function normalizeForFilter(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[013457@$!|+]/g, (c) => LEET[c] ?? c);
}

function buildIndex(stems: readonly string[]) {
  const exact = new Set(stems.flatMap((stem) => (PLURAL_ONLY.has(stem) ? ["", "s"] : SUFFIXES).map((suffix) => stem + suffix)));
  return { exact, squeezed: new Set([...exact].map(squeeze)) };
}

const INDEX: [ProfanityTier, ReturnType<typeof buildIndex>][] = [
  ["slur", buildIndex(SLURS)],
  ["profanity", buildIndex(PROFANITY)],
];

/** Look-alike symbols at the edges of a word are punctuation ("fag!" is "fag"); `normalizeForFilter` reads the ones inside ("b!tch"). */
const dropEdgeSymbols = (text: string) => text.replace(/(?<![\p{L}\p{N}])[@$!|+]+|[@$!|+]+(?![\p{L}\p{N}])/gu, " ");

/** Every way to read the text as words: as written, and single letters split by separators joined ("f.u.c.k", "f u c k"). */
function words(normalized: string): string[] {
  const plain = normalized.split(/[^a-z]+/).filter(Boolean);
  const spelled = normalized.match(/\b[a-z](?:[^a-z0-9]+[a-z]\b)+/g)?.map((run) => run.replace(/[^a-z]/g, "")) ?? [];
  return [...plain, ...spelled];
}

/** A listed word, or one stretched out ("fuuuck", "a$$$"); squeezing only counts when the word had repeats, so "as" isn't "ass". */
function tierOf(word: string): ProfanityTier | null {
  const squeezed = squeeze(word);
  for (const [tier, { exact, squeezed: loose }] of INDEX) {
    if (exact.has(word) || (squeezed !== word && loose.has(squeezed))) return tier;
  }
  return null;
}

/** The worst tier found in `text`, or null when it's clean. */
export function checkText(text: string | null | undefined): ProfanityTier | null {
  if (!text) return null;
  const normalized = normalizeForFilter(text);
  const joined = normalized.replace(/[^a-z]/g, "");
  // Squeezed only for stems without doubles: "niger" (the country) must never read as a slur.
  const hit = ([infix]: [string, ProfanityTier]) => joined.includes(infix) || (squeeze(infix) === infix && squeeze(joined).includes(infix));
  let found: ProfanityTier | null = INFIXES.find(hit)?.[1] ?? null;
  if (found === "slur") return found;
  for (const word of [...words(normalized), ...words(normalizeForFilter(dropEdgeSymbols(text)))]) {
    const tier = tierOf(word);
    if (tier === "slur") return tier;
    found ??= tier;
  }
  return found;
}

/** Guest-typed text (`strict`) allows neither tier; a track's own title or artist allows swearing but not slurs. */
export function isClean(text: string | null | undefined, { strict = true }: { strict?: boolean } = {}): boolean {
  const tier = checkText(text);
  return tier == null || (!strict && tier === "profanity");
}
