import type { Metadata, Viewport } from "next";
import { SharedTracklist } from "@/components/share/shared-tracklist";

export const metadata: Metadata = { title: "Tracklist · MixInKey", robots: { index: false, follow: false }, referrer: "no-referrer" };

export const viewport: Viewport = { themeColor: "#09090b", width: "device-width", initialScale: 1, viewportFit: "cover" };

/** A played set's read-only tracklist from the DJ's link (stable URL shape: Phase 14's gigs feed links here). No login; the token decides. */
export default async function TracklistRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedTracklist token={token} />;
}
