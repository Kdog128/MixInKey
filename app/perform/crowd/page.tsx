import type { Metadata } from "next";
import { ChannelCrowdScreen } from "@/components/crowd/crowd-screen";

export const metadata: Metadata = { title: "Crowd screen · MixInKey" };

/**
 * The crowd screen on the DJ's own device: Perform mode opens it as a popup
 * (`?link=<the set's pick key>`) and the two talk over a BroadcastChannel.
 */
export default async function CrowdScreenPage({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const { link } = await searchParams;
  return <ChannelCrowdScreen link={link ?? "working"} />;
}
