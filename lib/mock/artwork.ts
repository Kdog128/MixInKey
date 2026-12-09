/**
 * Deterministic SVG album covers for mock mode, so artwork renders with no
 * network and no image files in git.
 *
 * Used by the mock provider fixtures (Spotify/iTunes/Deezer image URLs), the
 * mock DB seed (`tracks_cache.artwork_url`) and the mock-only route
 * `app/api/mock/artwork/[id]/route.ts`, which serves `renderCoverSvg`.
 *
 * Key exports: `mockArtworkUrl` (same-origin path for an album id),
 * `renderCoverSvg` (the SVG markup).
 */
import { findTrackByAlbumId, hashInts, type MockTrack } from "@/lib/mock/catalog";

const ARTWORK_ROUTE = "/api/mock/artwork";

/** Same-origin cover URL for a catalog album id. `size` only varies the URL (SVG scales). */
export function mockArtworkUrl(albumId: string, size?: string): string {
  const path = `${ARTWORK_ROUTE}/${encodeURIComponent(albumId)}.svg`;
  return size ? `${path}?size=${size}` : path;
}

/** [background-from, background-to, accent] per genre family. */
const PALETTES: Array<{ match: RegExp; colors: [string, string, string][] }> = [
  { match: /afro|organic/, colors: [["#3b1d0f", "#a0522d", "#f4b860"], ["#2a1a12", "#7c2d12", "#fbbf24"]] },
  { match: /garage|2-step|bassline|funky/, colors: [["#1e0b2e", "#7e22ce", "#22d3ee"], ["#0f172a", "#be185d", "#a5f3fc"]] },
  { match: /disco|french|filter|italo|balearic/, colors: [["#3f0d2a", "#db2777", "#fde68a"], ["#2e1065", "#c026d3", "#fcd34d"]] },
  { match: /tech|minimal|latin/, colors: [["#0c1a12", "#166534", "#bef264"], ["#111827", "#374151", "#a3e635"]] },
  { match: /deep|lo-fi|soulful|gospel/, colors: [["#0b1026", "#1e3a8a", "#5eead4"], ["#0a1f2a", "#155e75", "#93c5fd"]] },
  { match: /.*/, colors: [["#170f2e", "#4c1d95", "#c4b5fd"], ["#111827", "#3730a3", "#a78bfa"]] },
];

function paletteFor(track: MockTrack | undefined, h: number): [string, string, string] {
  const genres = track?.genres.join(" ") ?? "";
  const family = PALETTES.find((p) => p.match.test(genres)) ?? PALETTES[PALETTES.length - 1];
  return family.colors[h % family.colors.length];
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function motif(kind: number, accent: string, h: number[]): string {
  const a = (i: number, min: number, span: number) => min + (h[i] % span);
  switch (kind) {
    case 0: // concentric rings
      return [0, 1, 2, 3, 4]
        .map((i) => `<circle cx="${a(1, 180, 140)}" cy="${a(2, 150, 120)}" r="${30 + i * 34}" fill="none" stroke="${accent}" stroke-opacity="${0.75 - i * 0.13}" stroke-width="${10 - i * 1.5}"/>`)
        .join("");
    case 1: // sunset with stripes
      return `<circle cx="256" cy="${a(1, 220, 60)}" r="${a(2, 110, 50)}" fill="${accent}" fill-opacity="0.85"/>` +
        [0, 1, 2, 3, 4, 5].map((i) => `<rect x="0" y="${250 + i * 22}" width="512" height="${6 + i * 2}" fill="#000" fill-opacity="0.35"/>`).join("");
    case 2: // dot grid
      return Array.from({ length: 36 }, (_, i) => {
        const x = 76 + (i % 6) * 72;
        const y = 66 + Math.floor(i / 6) * 60;
        const r = 4 + ((h[3] >> i) & 7) * 2.2;
        return `<circle cx="${x}" cy="${y}" r="${r}" fill="${accent}" fill-opacity="0.8"/>`;
      }).join("");
    case 3: // waves
      return [0, 1, 2, 3, 4, 5, 6].map((i) => {
        const y = 110 + i * 40;
        const amp = a(1 + (i % 3), 14, 26);
        return `<path d="M0 ${y} C 128 ${y - amp}, 128 ${y + amp}, 256 ${y} S 384 ${y - amp}, 512 ${y}" fill="none" stroke="${accent}" stroke-opacity="${0.9 - i * 0.1}" stroke-width="5"/>`;
      }).join("");
    default: // diagonal bars
      return [0, 1, 2, 3, 4].map((i) => `<rect x="${-120 + i * 110}" y="-60" width="${36 + (h[i] % 30)}" height="640" fill="${accent}" fill-opacity="${0.18 + i * 0.12}" transform="rotate(${a(4, 18, 24)} 256 256)"/>`).join("");
  }
}

/** A 512×512 cover for an album id: genre palette, hashed motif, album + artist type. */
export function renderCoverSvg(albumId: string): string {
  const track = findTrackByAlbumId(albumId);
  const h = hashInts(`cover:${albumId}`, 6);
  const [from, to, accent] = paletteFor(track, h[0]);
  const title = escapeXml((track?.album.name ?? "Untitled").toUpperCase());
  const artist = escapeXml(track?.artists[0].name ?? "Unknown Artist");
  const angle = h[5] % 360;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">` +
    `<defs><linearGradient id="g" gradientTransform="rotate(${angle} .5 .5)"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>` +
    `<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></linearGradient></defs>` +
    `<rect width="512" height="512" fill="url(#g)"/>${motif(h[4] % 5, accent, h)}<rect width="512" height="512" fill="url(#s)"/>` +
    `<text x="32" y="446" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="700" letter-spacing="2" fill="#fff">${title}</text>` +
    `<text x="32" y="480" font-family="Helvetica, Arial, sans-serif" font-size="20" fill="#fff" fill-opacity=".75">${artist}</text></svg>`;
}
