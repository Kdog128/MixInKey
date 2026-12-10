/**
 * `exportList(format, list, settings, now)`: a set → one downloadable file
 * (name, MIME type, text). Also maps the set onto the CSV and M3U8 writers.
 * Pure; client and server.
 *
 * | Format         | File                       | MIME                      |
 * | -------------- | -------------------------- | ------------------------- |
 * | `rekordbox`    | `<slug>.rekordbox.xml`     | `application/xml`         |
 * | `m3u8`         | `<slug>.m3u8`              | `audio/x-mpegurl`         |
 * | `csv`          | `<slug>.csv`               | `text/csv;charset=utf-8`  |
 * | `buylist-html` | `<slug>-buy-list.html`     | `text/html;charset=utf-8` |
 * | `buylist-csv`  | `<slug>-buy-list.csv`      | `text/csv;charset=utf-8`  |
 *
 * `<slug>`: the list name in lowercase ASCII with dashes ("Friday at The
 * Blue Light" → "friday-at-the-blue-light"), else "mixinkey-set".
 *
 * - Set CSV, every field: position, title, artist, mix, album, BPM, key,
 *   Camelot, energy and danceability (0–1), duration (s), genres and sources
 *   ("; "-joined), release date, popularity, confidence, preview URL,
 *   Spotify id, ISRC, library ("owned", "missing", "" when not scanned),
 *   Beatport search link, the mix badge into the next track (`mixBadge`)
 *   and the file path.
 * - Both CSVs start with a UTF-8 byte-order mark: Excel reads UTF-8 only
 *   with it ("Café" turns into "CafÃ©" without); Numbers, Google Sheets and
 *   `parseCsv` skip it.
 * - M3U8: titled "<DJ name> — <list name>"; per track its length, "artist -
 *   title (mix)" and the absolute path (`filePathFor`).
 *
 * Used by the export dialog. Key export: `exportList`.
 */
import { mixBadge } from "@/lib/mix-badges";
import { beatportSearchUrl, buyListHtml, buyListRows } from "@/lib/export/buy-list";
import { toCsv } from "@/lib/export/csv";
import { toM3u8 } from "@/lib/export/m3u8";
import { camelotKeyOf, formatNumber, fullTitle, type ExportFile, type ExportFormat, type ExportList, type ExportSettings } from "@/lib/export/model";
import { filePathFor } from "@/lib/export/paths";
import { rekordboxXml } from "@/lib/export/rekordbox";

const SET_COLUMNS = [
  "Position", "Title", "Artist", "Mix", "Album", "BPM", "Key", "Camelot", "Energy", "Danceability", "Duration (s)", "Genres",
  "Release date", "Popularity", "Confidence", "Sources", "Preview URL", "Spotify ID", "ISRC", "Library", "Beatport search",
  "Transition to next", "File path",
];

function setRows({ tracks }: ExportList, settings: ExportSettings): string[][] {
  return [
    SET_COLUMNS,
    ...tracks.map((t, i) => {
      const key = camelotKeyOf(t);
      const next = tracks[i + 1];
      return [
        String(t.position), t.title, t.artist, t.mix ?? "", t.album, formatNumber(t.bpm), key?.musicalKey ?? t.musical_key ?? "",
        key?.label ?? "", formatNumber(t.energy), formatNumber(t.danceability), t.duration_ms ? String(Math.round(t.duration_ms / 1000)) : "",
        t.genres.join("; "), t.release_date ?? "", t.popularity == null ? "" : String(t.popularity), t.confidence ?? "",
        [...new Set(t.sources.map((s) => s.label))].join("; "), t.preview_url ?? "", t.spotify_id ?? "", t.isrc ?? "",
        t.owned == null ? "" : t.owned ? "owned" : "missing", beatportSearchUrl(t), (next && mixBadge(t, next)?.label) ?? "",
        filePathFor(t, settings),
      ];
    }),
  ];
}

function m3u8(list: ExportList, settings: ExportSettings): string {
  return toM3u8({
    title: [settings.djName.trim(), list.name.trim()].filter(Boolean).join(" — "),
    entries: list.tracks.map((t) => ({
      seconds: t.duration_ms ? t.duration_ms / 1000 : null,
      label: [t.artist.trim(), fullTitle(t)].filter(Boolean).join(" - "),
      path: filePathFor(t, settings),
    })),
  });
}

const csv = (rows: string[][]) => `\uFEFF${toCsv(rows)}`;

const FORMATS: Record<ExportFormat, { suffix: string; mime: string; render: (list: ExportList, settings: ExportSettings, now: Date) => string }> = {
  rekordbox: { suffix: ".rekordbox.xml", mime: "application/xml", render: rekordboxXml },
  m3u8: { suffix: ".m3u8", mime: "audio/x-mpegurl", render: m3u8 },
  csv: { suffix: ".csv", mime: "text/csv;charset=utf-8", render: (list, settings) => csv(setRows(list, settings)) },
  "buylist-html": { suffix: "-buy-list.html", mime: "text/html;charset=utf-8", render: (list, settings) => buyListHtml(list, settings.djName) },
  "buylist-csv": { suffix: "-buy-list.csv", mime: "text/csv;charset=utf-8", render: (list) => csv(buyListRows(list)) },
};

const slug = (name: string) =>
  name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-+|-+$/g, "") || "mixinkey-set";

export function exportList(format: ExportFormat, list: ExportList, settings: ExportSettings, now = new Date()): ExportFile {
  const { suffix, mime, render } = FORMATS[format];
  return { format, filename: `${slug(list.name)}${suffix}`, mime, text: render(list, settings, now) };
}
