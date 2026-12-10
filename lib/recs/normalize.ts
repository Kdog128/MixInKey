/**
 * Title/artist normalization for recommendation lookups.
 *
 * Spotify titles carry noise that Last.fm and Spotify search don't index:
 * typographic quotes ("DON’T"), all-caps, mix/edit suffixes ("- Mixed",
 * "(Extended Mix)"), featured-artist credits, and upload junk such as
 * "(BBC Radio 1 Rip)" or "[FREE DL]". These helpers turn a raw title into the
 * forms worth looking up, give a stable key for dedupe, clean titles for
 * display, and spot uploads that aren't real releases.
 */

const QUOTES: Array<[RegExp, string]> = [
  [/[‘’‚‛′`´]/g, "'"],
  [/[“”„‟″]/g, '"'],
];

/** Versions that are the same recording for lookup purposes. */
const VERSION_WORDS =
  "mixed|original mix|extended mix|extended|radio edit|radio mix|club mix|edit|original|mix cut|remaster(?:ed)?(?: \\d{4})?|\\d{4} remaster(?:ed)?|a ?c?capp?ella|instrumental|dub|vip|clean|explicit";

const FEAT = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s.*$/i;
const DASH_VERSION = new RegExp(`\\s+[-–—]\\s+(?:${VERSION_WORDS})\\s*$`, "i");
const BRACKET_VERSION = new RegExp(`\\s*[([]\\s*(?:${VERSION_WORDS})\\s*[)\\]]`, "gi");
/** Upload noise that isn't part of any release title: radio rips, "official audio", free-download tags. */
const BRACKET_NOISE =
  /\s*[([][^)\]]*\b(?:rip|free\s*(?:dl|download)|official\s*(?:audio|video|visuali[sz]er)|lyrics?|hq|hd|premiere|out now)\b[^)\]]*[)\]]/gi;
const PREFIX_NOISE = /^\s*(?:premiere|exclusive|free\s*(?:dl|download))\s*[:|-]\s*/i;
/** A remix credit, wherever the remix word sits in it ("X Remix", "X Remix Edit", "Remix - Radio Edit"). */
// The credit after the dash stops at a bracket's close: "Song (Artist - Club Remix)" is a bracketed credit, for BRACKET_REMIX.
const DASH_REMIX = /\s+[-–—]\s+(?:(?!\s[-–—]\s)[^–—)\]])*?\b(?:remix|rework|re-?edit|bootleg|flip|version)\b(?:(?!\s[-–—]\s)[^–—)\]])*$/i;
const BRACKET_REMIX = /\s*[([][^)\]]*\b(?:remix|rework|re-?edit|bootleg|flip|version)\b[^)\]]*[)\]]/gi;

export function straightenQuotes(value: string): string {
  return QUOTES.reduce((text, [pattern, plain]) => text.replace(pattern, plain), value);
}

function squash(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Title with quotes straightened and mix/edit/feat noise removed.
 * `dropRemix` also removes "(X Remix)"-style credits, giving the original song.
 */
export function cleanTitle(title: string, { dropRemix = false } = {}): string {
  let text = straightenQuotes(title);
  // Suffixes can stack ("Song (Extended Mix) - Mixed"), so strip until stable.
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text
      .replace(PREFIX_NOISE, "")
      .replace(BRACKET_NOISE, "")
      .replace(FEAT, "")
      .replace(DASH_VERSION, "")
      .replace(BRACKET_VERSION, "");
    if (dropRemix) text = text.replace(DASH_REMIX, "").replace(BRACKET_REMIX, "");
    text = squash(text);
  }
  return text || squash(straightenQuotes(title));
}

/** Distinct title forms to try in order: as credited, then the original song. */
export function titleVariants(title: string): string[] {
  return [...new Set([cleanTitle(title), cleanTitle(title, { dropRemix: true })])].filter(Boolean);
}

/** Credited artists from a Spotify-style "A, B feat. C" string. */
export function splitArtists(artist: string): string[] {
  return straightenQuotes(artist)
    .split(/\s*,\s*|\s+(?:feat\.?|ft\.?|featuring|with)\s+/i)
    .map(squash)
    .filter(Boolean);
}

export function primaryArtist(artist: string): string {
  return splitArtists(artist)[0] ?? "";
}

/** Case- and punctuation-insensitive form for comparing names. */
export function foldText(value: string): string {
  return squash(
    straightenQuotes(value)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}' ]+/gu, " ")
  );
}

/** Stable dedupe key: same song by the same lead artist, ignoring versions. */
export function trackKey(title: string, artist: string): string {
  return `${foldText(cleanTitle(title, { dropRemix: true }))}::${foldText(primaryArtist(artist))}`;
}

/** Radio shows, stream rips and DJ-mix cuts: never a track a DJ can buy and play. */
const NON_RELEASE_TITLE =
  /\b(?:armada stream|asot|a state of trance|episode|podcast|radio show|essential mix|live (?:at|from|@)|tracklist|full set|mix cut)\b|\(\s*mixed\s*\)|\s[-–—]\s*mixed\s*$|\*\*|#\s?\d{1,4}\b|\[[A-Z]{2,6}\s?\d{2,5}\]/i;
const NON_RELEASE_ALBUM = /\(\s*(?:dj|continuous)\s*mix\s*\)|\b(?:a state of trance|asot|armada stream|radio show|episode|podcast|essential mix)\b/i;

export function isNonRelease(title: string, album?: string | null): boolean {
  const name = straightenQuotes(title);
  return NON_RELEASE_TITLE.test(name) || NON_RELEASE_ALBUM.test(album ?? "");
}

/**
 * Release version preference: lower is better. The original or extended mix
 * first, then a plain title, then edits and remixes, then everything else.
 */
export function versionRank(title: string): number {
  if (/\b(?:original|extended)(?: mix)?\b/i.test(title)) return 0;
  if (!/[([]|\s[-–—]\s/.test(title)) return 1;
  if (/\b(?:radio|edit|remix|rework|vip|dub)\b/i.test(title)) return 2;
  return 3;
}

/** A title fit to show: quotes straightened, upload junk and catalogue codes gone, mix name kept. */
export function displayTitle(title: string): string {
  return squash(
    straightenQuotes(title)
      .replace(PREFIX_NOISE, "")
      .replace(BRACKET_NOISE, "")
      .replace(/\[[A-Z]{2,6}\s?\d{2,5}\]/g, "")
      .replace(/\*+/g, "")
  ) || squash(straightenQuotes(title));
}
