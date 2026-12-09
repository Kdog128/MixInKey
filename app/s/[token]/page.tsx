import type { Metadata, Viewport } from "next";
import { SharedPool } from "@/components/share/shared-pool";

export const metadata: Metadata = { title: "Track pool · MixInKey", robots: { index: false, follow: false }, referrer: "no-referrer" };

export const viewport: Viewport = { themeColor: "#09090b", width: "device-width", initialScale: 1, viewportFit: "cover" };

/** A gig's read-only track pool from the DJ's link. No login; the token decides. */
export default async function PoolShareRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedPool token={token} />;
}
