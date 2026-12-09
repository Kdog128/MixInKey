import type { Metadata, Viewport } from "next";
import { GuestPage } from "@/components/guest/guest-page";

export const metadata: Metadata = { title: "Party playlist · MixInKey", robots: { index: false, follow: false } };

export const viewport: Viewport = { themeColor: "#09090b", width: "device-width", initialScale: 1, viewportFit: "cover" };

/** Friends add tracks to a gig's pool ahead of time, from the DJ's link. No login; the token decides what it may do. */
export default async function GuestRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <GuestPage token={token} />;
}
