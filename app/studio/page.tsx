"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { AssistPanel } from "@/components/studio/assist-panel";
import { MashupEditor } from "@/components/studio/mashup-editor";
import { ReEditPanel, type EditDeck } from "@/components/studio/re-edit-panel";
import { RmxTaskBanner, type TaskAction } from "@/components/studio/rmx-task-banner";
import { TrackSlot } from "@/components/studio/track-slot";
import { ruleBasedSuggestions, type AssistInput, type AssistSuggestion, type AssistTrack } from "@/lib/studio/assist";
import { parseStudioTask } from "@/lib/rmx/moments";
import { editBlockedReason, editsFor, radioToExtended, withEdits, type DeckEdits, type EditOp } from "@/lib/studio/edits";
import type { Placement } from "@/lib/studio/mashup";
import { usePreview } from "@/lib/studio/use-preview";
import { useStudioTrack, type StudioTrack } from "@/lib/studio/use-studio-track";
import { useTrackAnalysis, type TrackAnalysis } from "@/lib/studio/use-track-analysis";
import { COHESIVE_PANEL_CLASS, COHESIVE_SURFACE_STYLE, PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const COLORS = { a: "#a855f7", b: "#3b82f6" } as const;

const noSubscription = () => () => {};

function assistTrack(track: StudioTrack, analysis: TrackAnalysis): AssistTrack | null {
  if (!track.bpm || !track.camelot || analysis.bars === 0) return null;
  return {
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
  const hashes = { a: a?.hash, b: b?.hash };
  const [placement, setPlacement] = useState<{ key: string; value: Placement } | null>(null);
  // Each deck's edits live under its own file, so changing Track B never wipes Track A's.
  const [edits, setEdits] = useState<DeckEdits>({});
  const editOps = editsFor(edits, hashes);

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

  // An RMX task sent from the Set Planner (`?task=`): names and numbers only, never audio.
  const search = useSyncExternalStore(noSubscription, () => window.location.search, () => "");
  const task = useMemo(() => parseStudioTask(new URLSearchParams(search).get("task")), [search]);
  const [taskClosed, setTaskClosed] = useState(false);
  const [taskApplied, setTaskApplied] = useState<string | null>(null);

  const taskAction = ((): TaskAction | null => {
    if (!task?.preset) return null;
    const sections = analysisA?.sections ?? [];
    const firstDrums = sections.find((s) => s.drums)?.start ?? 0;
    const breakdown = sections.find((s) => s.label === "breakdown" && s.bars > 8);
    const needsStems = task.preset !== "trim-breakdown";
    const blocked = !a
      ? "Load Track A first."
      : !analysisA
        ? "Waiting for Track A's BPM."
        : needsStems && !a.stems
          ? "Split Track A's stems first."
          : task.preset === "trim-breakdown" && !breakdown
            ? "No breakdown longer than 8 bars found in Track A."
            : null;
    const ops: EditOp[] =
      task.preset === "radio-to-extended"
        ? radioToExtended(firstDrums)
        : task.preset === "drum-intro"
          ? [{ kind: "drum-intro", bars: 16, from: firstDrums }]
          : breakdown
            ? [{ kind: "cut", from: breakdown.start + 8, to: breakdown.start + breakdown.bars }]
            : [];
    const label = {
      "radio-to-extended": "Apply radio → extended to Track A",
      "drum-intro": "Add a 16-bar drum-only intro to Track A",
      "trim-breakdown": "Cut Track A's breakdown to 8 bars",
    }[task.preset];
    return {
      label,
      blocked,
      applied: a != null && taskApplied === a.hash,
      onApply: () => {
        setEdits(withEdits(edits, "a", hashes.a, [...editOps.a, ...ops]));
        setTaskApplied(hashes.a ?? null);
      },
    };
  })();

  function closeTask() {
    setTaskClosed(true);
    window.history.replaceState(null, "", "/studio");
  }

  function apply(s: AssistSuggestion) {
    if (s.kind === "pair") {
      setPlacement({ key: pairKey, value: { vocalStart: s.vocalStart, bars: s.bars, landing: s.landing, nudgeMs: 0 } });
    } else {
      setEdits(withEdits(edits, s.track, hashes[s.track], [...editOps[s.track], s.edit]));
    }
  }

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader icon="audio-waveform" title="Studio" />
        <p
          className={cn("flex w-fit max-w-full items-center gap-2 rounded-xl border border-white/10 px-3 py-1 text-xs text-muted-foreground", COHESIVE_PANEL_CLASS)}
          style={COHESIVE_SURFACE_STYLE}
        >
          <ShieldCheck className="size-3.5 flex-shrink-0 text-emerald-400" />
          Runs on this device. Your files never leave the browser, and nothing is shared.
        </p>

        {task && !taskClosed && <RmxTaskBanner task={task} a={a} b={b} action={taskAction} onDismiss={closeTask} />}

        <div className="grid items-start gap-3 md:grid-cols-2">
          <TrackSlot deck={deckA} label="Track A" role="the vocal" color={COLORS.a} preview={preview} analysis={analysisA} />
          <TrackSlot deck={deckB} label="Track B" role="the instrumental" color={COLORS.b} preview={preview} analysis={analysisB} />
        </div>

        {assistInput && (
          <AssistPanel
            input={assistInput}
            onApply={apply}
            blockedReason={(s) => (s.kind === "edit" ? editBlockedReason(s.edit, s.track, Boolean((s.track === "a" ? a : b)?.stems)) : null)}
          />
        )}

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
            onOpsChange={(key, value) => setEdits(withEdits(edits, key, hashes[key], value))}
            preview={preview}
          />
        )}
      </div>
    </main>
  );
}
