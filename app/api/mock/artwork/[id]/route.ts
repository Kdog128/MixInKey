/**
 * Mock-mode album covers: `GET /api/mock/artwork/<albumId>.svg` renders the
 * deterministic SVG from `lib/mock/artwork.ts` (the URLs every mock provider
 * puts in its image fields). 404 outside mock mode and for unknown albums.
 */
import { renderCoverSvg } from "@/lib/mock/artwork";
import { findTrackByAlbumId } from "@/lib/mock/catalog";
import { isMockMode } from "@/lib/mock/env";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const albumId = (await context.params).id.replace(/\.svg$/, "");
  if (!isMockMode() || !findTrackByAlbumId(albumId)) return new Response("Not found", { status: 404 });
  return new Response(renderCoverSvg(albumId), {
    headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400, immutable" },
  });
}
