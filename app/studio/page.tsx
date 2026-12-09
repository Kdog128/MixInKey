"use client";

import { useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { AssistPanel } from "@/components/studio/assist-panel";
import { MashupEditor } from "@/components/studio/mashup-editor";
import { ReEditPanel, type EditDeck } from "@/components/studio/re-edit-panel";
import { TrackSlot } from "@/components/studio/track-slot";
import { ruleBasedSuggestions, type AssistInput, type AssistSuggestion, type AssistTrack } from "@/lib/studio/assist";
import type { EditOp } from "@/lib/studio/edits";
import type { Placement } from "@/lib/studio/mashup";
import { usePreview } from "@/lib/studio/use-preview";
import { useStudioTrack, type StudioTrack } from "@/lib/studio/use-studio-track";
import { useTrackAnalysis, type TrackAnalysis } from "@/lib/studio/use-track-analysis";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const COLORS = { a: "#a855f7", b: "#3b82f6" } as const;

function assistTrack(track: StudioTrack, analysis: TrackAnalysis): AssistTrack | null {
  if (!track.bpm || !track.camelot || analysis.bars === 0) return null;
  return {
    title: track.title,
    artist: track.artist,
    bpm: track.bpm,
    camelot: track.camelot.label,
    bars: analysis.bars,
    sections: analysis.sections.map(({ label, start, bars, vocals, drums }) => ({ label, start, bars, vocals, drums })),
  };
}

export default function StudioPage() {
  const deckA = useStudioTrack();
  const deckB = useStudioTrack();
  const preview = usePreview();
  const a = deckA.track;
  const b = deckB.track;
  const analysisA = useTrackAnalysis(a);
  const analysisB = useTrackAnalysis(b);

  const pairKey = `${a?.hash}:${b?.hash}`;
  const [placement, setPlacement] = useState<{ key: string; value: Placement } | null>(null);
  const [ops, setOps] = useState<{ key: string; value: Record<"a" | "b", EditOp[]> } | null>(null);
  const editOps = ops?.key === pairKey ? ops.value : { a: [], b: [] };

  const assistInput = useMemo<AssistInput | null>(() => {
    const ta = a && analysisA ? assistTrack(a, analysisA) : null;
    const tb = b && analysisB ? assistTrack(b, analysisB) : null;
    return ta && tb ? { a: ta, b: tb } : null;
  }, [a, b, analysisA, analysisB]);

  const mashupReady = Boolean(a?.stems && b?.stems && analysisA && analysisB && assistInput);
  const defaultPlacement = useMemo<Placement>(() => {
    const pair = assistInput && ruleBasedSuggestions(assistInput).find((s) => s.kind === "pair");
    return pair?.kind === "pair"
      ? { vocalStart: pair.vocalStart, bars: pair.bars, landing: pair.landing, nudgeMs: 0 }
      : { vocalStart: 0, bars: 8, landing: 0, nudgeMs: 0 };
  }, [assistInput]);
  const currentPlacement = placement?.key === pairKey ? placement.value : defaultPlacement;

  const editDecks: EditDeck[] = [];
  if (a && analysisA?.bars) editDecks.push({ key: "a", label: "Track A", color: COLORS.a, track: a, analysis: analysisA });
  if (b && analysisB?.bars) editDecks.push({ key: "b", label: "Track B", color: COLORS.b, track: b, analysis: analysisB });

  function apply(s: AssistSuggestion) {
    if (s.kind === "pair") {
      setPlacement({ key: pairKey, value: { vocalStart: s.vocalStart, bars: s.bars, landing: s.landing, nudgeMs: 0 } });
    } else {
      setOps({ key: pairKey, value: { ...editOps, [s.track]: [...editOps[s.track], s.edit] } });
    }
  }

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader icon="audio-waveform" title="Studio" />
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 flex-shrink-0 text-emerald-400" />
          Runs on this device. Your files never leave the browser, and nothing is shared.
        </p>

        <div className="grid items-start gap-3 md:grid-cols-2">
          <TrackSlot deck={deckA} label="Track A" role="the vocal" color={COLORS.a} preview={preview} analysis={analysisA} />
          <TrackSlot deck={deckB} label="Track B" role="the instrumental" color={COLORS.b} preview={preview} analysis={analysisB} />
        </div>

        {assistInput && <AssistPanel input={assistInput} onApply={apply} />}

        {mashupReady ? (
          <MashupEditor
            a={a!}
            b={b!}
            analysisA={analysisA!}
            analysisB={analysisB!}
            placement={currentPlacement}
            onPlacementChange={(value) => setPlacement({ key: pairKey, value })}
            preview={preview}
          />
        ) : (
          a &&
          b && (
            <p className="rounded-xl border border-dashed border-border px-4 py-3 text-center text-xs text-muted-foreground">
              Split stems on both tracks to build a mashup.
            </p>
          )
        )}

        {editDecks.length > 0 && (
          <ReEditPanel
            decks={editDecks}
            ops={editOps}
            onOpsChange={(key, value) => setOps({ key: pairKey, value: { ...editOps, [key]: value } })}
            preview={preview}
          />
        )}
      </div>
    </main>
  );
}
