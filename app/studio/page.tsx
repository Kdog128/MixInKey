"use client";

import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { TrackSlot } from "@/components/studio/track-slot";
import { usePreview } from "@/lib/studio/use-preview";
import { useStudioTrack } from "@/lib/studio/use-studio-track";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export default function StudioPage() {
  const deckA = useStudioTrack();
  const deckB = useStudioTrack();
  const preview = usePreview();

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader icon="audio-waveform" title="Studio" />
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 flex-shrink-0 text-emerald-400" />
          Runs on this device. Your files never leave the browser, and nothing is shared.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <TrackSlot deck={deckA} label="Track A" role="the vocal" color="#a855f7" preview={preview} />
          <TrackSlot deck={deckB} label="Track B" role="the instrumental" color="#3b82f6" preview={preview} />
        </div>
      </div>
    </main>
  );
}
