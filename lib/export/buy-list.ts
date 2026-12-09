/**
 * The Beatport buy list: the tracks the DJ doesn't own yet, each with a
 * Beatport search link, as a standalone HTML page or CSV rows. Search links
 * only: Beatport has no public API that lets another app add to a cart or
 * wishlist (`BEATPORT_LIMIT`, said wherever the buy list is offered and in
 * the page's footer). Phase 15 builds a Beatport cart on top of `toBuy` and
 * `beatportSearchUrl`. Pure; client and server.
 *
 * - `toBuy`: every track the library match didn't find (`owned !== true`),
 *   so when the library wasn't scanned, every track. The page says so.
 * - `beatportSearchUrl`: Beatport's track search for the first artist, the
 *   title and the mix credit, with brackets and " - " as spaces. Only the
 *   first artist: Spotify's full artist list rarely matches Beatport's
 *   credits, and a duo ("Chase & Status") stays whole.
 * - `buyListHtml`: one page, no scripts or external assets, a dark inline
 *   style like the app's; the DJ name, the list name and "N to buy" on top,
 *   then per track its set position, artist – title (mix), BPM, Camelot key
 *   and a "Search Beatport" link that opens a new tab. Every text is escaped.
 * - `buyListRows`: Position, Artist, Title, Mix, BPM, Camelot, Beatport
 *   search, with a header row (written by `exportList` with `toCsv`).
 *
 * Key exports: `toBuy`, `beatportSearchUrl`, `buyListHtml`, `buyListRows`,
 * `BEATPORT_LIMIT`.
 */
import { camelotKeyOf, formatNumber, fullTitle, mixCredit, type ExportList, type ExportTrack } from "@/lib/export/model";
import { escapeXml } from "@/lib/rekordbox/xml";
import type { Track } from "@/lib/track";

/** Why the buy list is search links, in the app's words (the export dialog, Prep's library panel, the page's footer). */
export const BEATPORT_LIMIT =
  "Beatport has no public API that lets other apps add tracks to your cart or wishlist, so MixInKey can’t do it for you: each track links to a Beatport search, and you add it from there.";

export const toBuy = <T extends Pick<ExportTrack, "owned">>(tracks: readonly T[]): T[] => tracks.filter((t) => t.owned !== true);

export function beatportSearchUrl(track: Pick<Track, "artist" | "title" | "mix">): string {
  const artist = track.artist.split(/,|\s(?:feat|ft|vs)\.?\s/i)[0];
  const query = `${artist} ${track.title} ${mixCredit(track)}`.replace(/[()[\]]|\s-\s/g, " ").replace(/\s+/g, " ").trim();
  return `https://www.beatport.com/search/tracks?q=${encodeURIComponent(query)}`;
}

const STYLE = `:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#09090b;color:#fafafa;font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:48px 20px 64px}
header{margin-bottom:24px}
.dj{margin:0;color:#a1a1aa;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}
h1{margin:4px 0 8px;font-size:28px;line-height:1.2;letter-spacing:-.01em}
.count{margin:0;color:#a1a1aa}
.count strong{color:#c4b5fd;font-weight:600}
ul{list-style:none;margin:0;padding:0;border:1px solid #27272a;border-radius:12px;background:#18181b;overflow:hidden}
li{display:grid;grid-template-columns:2rem minmax(0,1fr) auto auto;gap:4px 16px;align-items:baseline;padding:12px 16px;border-top:1px solid #27272a}
li:first-child{border-top:0}
.pos{color:#71717a;font-variant-numeric:tabular-nums;text-align:right}
.track{overflow-wrap:anywhere}
.artist{font-weight:600}
.meta{color:#a1a1aa;font-variant-numeric:tabular-nums;white-space:nowrap}
a{color:#c4b5fd;font-weight:500;text-decoration:none;white-space:nowrap;border-radius:4px}
a:hover{color:#ddd6fe;text-decoration:underline}
a:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}
.empty{margin:0;padding:24px 16px;border:1px solid #27272a;border-radius:12px;background:#18181b;color:#a1a1aa}
footer{margin-top:24px;color:#71717a;font-size:12px}
@media (max-width:560px){main{padding:32px 16px 48px}h1{font-size:24px}li{grid-template-columns:1.5rem minmax(0,1fr) auto;gap:4px 12px}.track{grid-column:2/4}.meta{grid-column:2}}`;

export function buyListHtml(list: ExportList, djName: string): string {
  const name = list.name.trim() || "MixInKey set";
  const tracks = toBuy(list.tracks);
  const scanned = list.tracks.some((t) => t.owned != null);
  const total = list.tracks.length;
  const note = total === 0 ? "" : scanned ? ` · ${total - tracks.length} of ${total} already in your library` : " · library not scanned, so every track is listed";
  const rows = tracks.map((t) => {
    const meta = [t.bpm ? `${formatNumber(t.bpm)} BPM` : "", camelotKeyOf(t)?.label ?? ""].filter(Boolean).join(" · ");
    const [artist, title] = [escapeXml(t.artist), escapeXml(fullTitle(t))];
    const link = `<a href="${escapeXml(beatportSearchUrl(t))}" target="_blank" rel="noopener" aria-label="Search Beatport for ${artist} – ${title}">Search Beatport <span aria-hidden="true">↗</span></a>`;
    return `<li><span class="pos">${t.position}</span><span class="track"><span class="artist">${artist}</span> – ${title}</span><span class="meta">${meta}</span>${link}</li>`;
  });
  const empty = total === 0 ? "This list has no tracks yet." : "Nothing to buy: every track is in your library.";
  const body = tracks.length > 0 ? `<ul>\n${rows.join("\n")}\n</ul>` : `<p class="empty">${empty}</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Buy list · ${escapeXml(name)}</title>
<style>
${STYLE}
</style>
</head>
<body>
<main>
<header>
${djName.trim() ? `<p class="dj">${escapeXml(djName.trim())}</p>\n` : ""}<h1>${escapeXml(name)}</h1>
<p class="count"><strong>${tracks.length} to buy</strong>${note}</p>
</header>
${body}
<footer>Exported from MixInKey. ${escapeXml(BEATPORT_LIMIT)}</footer>
</main>
</body>
</html>
`;
}

export function buyListRows(list: ExportList): string[][] {
  return [
    ["Position", "Artist", "Title", "Mix", "BPM", "Camelot", "Beatport search"],
    ...toBuy(list.tracks).map((t) => [String(t.position), t.artist, t.title, t.mix ?? "", formatNumber(t.bpm), camelotKeyOf(t)?.label ?? "", beatportSearchUrl(t)]),
  ];
}
