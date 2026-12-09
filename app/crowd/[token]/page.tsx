import type { Metadata } from "next";
import { TokenCrowdScreen } from "@/components/crowd/token-crowd-screen";

export const metadata: Metadata = { title: "Crowd screen · MixInKey", robots: { index: false, follow: false } };

/** A crowd screen on another device (a TV, tablet or phone), from the DJ's read-only crowd link. */
export default async function TokenCrowdPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TokenCrowdScreen token={token} />;
}
