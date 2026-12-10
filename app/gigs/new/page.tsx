import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
        <Link
          href="/gigs"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]"
        >
          <ArrowLeft className="size-3.5" />
          All gigs
        </Link>
        <PageHeader
          icon="shovel"
          title="New gig"
          description="MixInKey digs the 50: fresh web research every time, with every BPM and key cross-checked by MixInKey's own providers. You curate, you play."
        />
        <WaysIn current={way} />
        {way === "track" ? <SeedTrackFlow /> : <BriefComposer />}
      </div>
    </main>
  );
}
