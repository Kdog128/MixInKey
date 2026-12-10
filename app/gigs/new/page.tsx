import type { Metadata } from "next";
import { BriefComposer } from "@/components/dig/brief-composer";
import { SeedTrackFlow } from "@/components/dig/seed-track-flow";
import { WaysIn } from "@/components/dig/ways-in";
import { PageHeader } from "@/components/page-header";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "New gig | MixInKey" };

/** Dig's entry point: write a brief, or seed one track and answer the vibe questions (`?from=track`). */
export default async function NewGigPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const way = (await searchParams).from === "track" ? "track" : "brief";
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader icon="calendar" title="New gig" back={{ href: "/gigs", label: "Gigs" }} />
        <WaysIn current={way} />
        {way === "track" ? <SeedTrackFlow /> : <BriefComposer />}
      </div>
    </main>
  );
}
