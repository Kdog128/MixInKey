/**
 * Track names from text, for files without usable tags and for the matcher:
 * `parseFilename` reads "Artist - Title (Mix)" from a file path, and
 * `splitTitle` separates a title from its version credit. Pure.
 *
 * - `parseFilename("House/01. Amani Sol - Umoya (Extended Mix).mp3")` →
 *   `{ artist: "Amani Sol", title: "Umoya", mix: "Extended Mix" }`. The
 *   extension and a leading track number ("01 ", "01. ", "01 - ", "A1 ",
 *   "1-03 ") go; underscores become spaces in names without spaces; the name
 *   splits on its first " - " (or " – ", " — "). Without a separator it's
 *   just a title. Folders aren't read: they are as often genres or dates
 *   ("Afro House - 2024") as "Artist - Release", and a wrong artist would
 *   hide a match where a missing one only loosens it.
 * - `splitTitle("Umoya (feat. Zola) [Black Coffee Remix]")` →
 *   `{ title: "Umoya (feat. Zola)", mix: "Black Coffee Remix" }`. Trailing
 *   "(…)"/"[…]" groups and a trailing " - …" part are version credits when
 *   they name one (Mix, Remix, Edit, Dub, VIP, Version, Remaster, Live, Part…);
 *   "(feat. X)"/"(with X)" groups stay in the title; other bracketed groups
 *   (labels, years, catalogue numbers) are dropped.
 *
 * Used by `scan.ts` (the filename fallback, and tag titles split the same
 * way) and `match.ts`. Key exports: `parseFilename`, `splitTitle`,
 * `FilenameTags`.
 */

export interface FilenameTags {
  artist: string | null;
  title: string;
  mix: string | null;
}

const VERSION_WORD = /\b(?:mix|remix|rmx|edit|dub|version|vip|rework|bootleg|flip|instrumental|acapella|remaster(?:ed)?|extended|original|radio|club|live|reprise|part|pt)\b/i;
const FEAT_GROUP = /^(?:feat\.?|ft\.?|featuring|with)\s/i;
/** "01 ", "01. ", "01 - ", "1-03 ", "A1 ", "12. ": an unpadded bare number ("50 Cent") is kept. */
const TRACK_NUMBER = /^(?:\d{1,2}-\d{1,3}|[A-H]\d{1,2}|0\d|\d{1,3}(?=\s*[.)_-]))(?:\s*[.)_-]\s*|\s+)/;
const SEPARATOR = /\s[-–—]\s/;

export function splitTitle(raw: string): { title: string; mix: string | null } {
  let title = raw.trim();
  const feats: string[] = [];
  const credits: string[] = [];
  for (;;) {
    const group = title.match(/^(.*?)\s*[([]([^()[\]]*)[)\]]$/);
    const dash = group ? null : title.match(/^(.*\S)\s+[-–—]\s+(.+)$/);
    const [, rest, part] = group ?? dash ?? [];
    const credit = part?.trim() ?? "";
    if (!rest?.trim() || (dash && !VERSION_WORD.test(credit))) break;
    title = rest.trim();
    if (FEAT_GROUP.test(credit)) feats.unshift(`(${credit})`);
    else if (VERSION_WORD.test(credit)) credits.unshift(credit);
  }
  return { title: [title, ...feats].join(" "), mix: credits.join(", ") || null };
}

export function parseFilename(path: string): FilenameTags {
  let name = path.slice(path.lastIndexOf("/") + 1).replace(/\.[a-z0-9]{1,5}$/i, "");
  if (!name.includes(" ")) name = name.replace(/_+/g, " ");
  name = name.replace(/\s+/g, " ").trim().replace(TRACK_NUMBER, "");
  const separator = SEPARATOR.exec(name);
  const artist = separator ? name.slice(0, separator.index).trim() : "";
  const { title, mix } = splitTitle(separator ? name.slice(separator.index + separator[0].length) : name);
  return { artist: artist || null, title, mix };
}
