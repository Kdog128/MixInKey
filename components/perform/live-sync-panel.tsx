"use client";

import { useId, useState } from "react";
import { Cable, ChevronDown, ChevronLeft, ChevronRight, Loader2, ScanLine } from "lucide-react";
import { DeckStrip } from "@/components/perform/deck-strip";
import { LEARN_CONTROLS, describeBinding } from "@/lib/midi/mapping";
import { describePerformEvent } from "@/lib/midi/sync";
import type { ControllerSync } from "@/lib/midi/use-controller-sync";
import {
  COHESIVE_CONTROL_SURFACE_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface LiveSyncTrack {
  name: string;
  artist: string;
}

const BUTTON_CLASS = cn(
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
  COHESIVE_CONTROL_SURFACE_CLASS,
  "hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]",
  "disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-border disabled:hover:bg-transparent disabled:hover:text-inherit",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
);

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Connects a controller and shows what it says: the deck strip, now playing
 * and up next with manual Back/Next, learn mode and a session log. The host
 * owns `controller` (from `useControllerSync`) so the connection survives
 * this panel being hidden.
 */
export function LiveSyncPanel({
  controller,
  tracks,
}: {
  controller: ControllerSync;
  tracks: LiveSyncTrack[];
}) {
  const [learnOpen, setLearnOpen] = useState(false);
  const [positionsNote, setPositionsNote] = useState<string | null>(null);
  const learnId = useId();
  const title = (position: number) => `#${position + 1} ${tracks[position]?.name ?? "Unknown track"}`;
  const { status, input, mapping } = controller;
  const showLearn = learnOpen || (status === "ready" && input != null && !controller.mappingComplete);

  async function handleReadPositions() {
    setPositionsNote("Asking the DDJ-400 for its positions…");
    const sent = await controller.readPositions?.();
    setPositionsNote(sent ? "Positions read." : "Couldn't send the request. Move each fader once instead.");
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5">
        <Cable className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold tracking-wide text-foreground">Live sync</h3>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground/80">
            Connect your controller and now playing follows the decks. Back and Next always override it.
          </p>
        </div>
        <StatusChip controller={controller} />
      </div>

      {status === "unsupported" && (
        <p className="text-sm text-muted-foreground">
          Live sync needs Web MIDI, which works in Chrome or Edge on a computer.
        </p>
      )}

      {(status === "idle" || status === "denied" || status === "connecting") && (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => void controller.connect()}
            disabled={status === "connecting"}
            className="inline-flex items-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-2 text-sm font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] disabled:opacity-60"
          >
            {status === "connecting" ? <Loader2 className="size-4 animate-spin" /> : <Cable className="size-4" />}
            Connect controller
          </button>
          <p className="text-[11px] text-muted-foreground">
            {status === "denied"
              ? "MIDI access was blocked. Allow it in this site's settings, then try again."
              : "The DDJ-400 works out of the box. Any other controller works after a quick learn."}
          </p>
        </div>
      )}

      {status === "ready" && !input && (
        <p className="text-sm text-muted-foreground">No MIDI controller found. Plug one in and it appears here.</p>
      )}

      {status === "ready" && input && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {controller.inputs.length > 1 ? (
              <select
                aria-label="Controller"
                value={input.id}
                onChange={(e) => controller.selectInput(e.target.value)}
                className={cn(BUTTON_CLASS, "bg-transparent pr-2")}
                style={cohesiveSurfaceStyle()}
              >
                {controller.inputs.map((port) => (
                  <option key={port.id} value={port.id}>
                    {port.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-medium text-foreground">{input.name}</span>
            )}
            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
              {mapping == null
                ? "Not mapped yet"
                : mapping.id === "ddj-400"
                  ? "DDJ-400 mapping"
                  : controller.mappingComplete
                    ? "Learned mapping"
                    : "Learning…"}
            </span>
            <span className="flex flex-wrap gap-2 sm:ml-auto">
              {controller.readPositions && !controller.useLearned && (
                <button type="button" onClick={() => void handleReadPositions()} className={BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
                  <ScanLine className="size-3.5" />
                  Read positions
                </button>
              )}
              <button
                type="button"
                onClick={() => setLearnOpen((open) => !open)}
                aria-expanded={showLearn}
                aria-controls={learnId}
                className={cn(BUTTON_CLASS, showLearn && "border-[#a855f7]/40 bg-[#a855f7]/10 text-[#c084fc]")}
                style={showLearn ? undefined : cohesiveSurfaceStyle()}
              >
                Learn controls
                <ChevronDown className={cn("size-3 opacity-60 transition-transform", showLearn && "rotate-180")} />
              </button>
            </span>
          </div>
          {positionsNote && <p className="-mt-2 text-[11px] text-muted-foreground">{positionsNote}</p>}

          {showLearn && <LearnList id={learnId} controller={controller} />}

          <DeckStrip sync={controller.sync} trackTitle={title} />

          <NowNext controller={controller} tracks={tracks} title={title} />

          <SessionLog controller={controller} title={title} />
        </>
      )}
    </div>
  );
}

function StatusChip({ controller }: { controller: ControllerSync }) {
  const connected = controller.status === "ready" && controller.input != null;
  return (
    <span
      className={cn(
        "inline-flex flex-shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        connected ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-border text-muted-foreground"
      )}
    >
      <span className={cn("size-1.5 rounded-full", connected ? "bg-emerald-400" : "bg-muted-foreground/60")} />
      {connected ? controller.input!.name : controller.status === "connecting" ? "Connecting…" : "Not connected"}
    </span>
  );
}

function LearnList({ id, controller }: { id: string; controller: ControllerSync }) {
  const learned = controller.learned?.bindings ?? [];
  return (
    <div id={id} className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-2 p-3")} style={cohesiveSurfaceStyle()}>
      <p className="text-[11px] leading-snug text-muted-foreground">
        Press Learn, then press or move that control on your controller.
        {controller.builtIn && controller.useLearned && " Your learned mapping replaces the DDJ-400 one."}
      </p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {LEARN_CONTROLS.map((target, i) => {
          const binding = learned.find((b) => b.control === target.control && b.deck === target.deck);
          const armed = controller.learning === i;
          return (
            <li
              key={target.label}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                armed ? "border-[#a855f7]/50 bg-[#a855f7]/10" : "border-border"
              )}
            >
              <span className="min-w-0 flex-1 truncate text-foreground">{target.label}</span>
              <span className={cn("font-mono text-[11px]", armed ? "text-[#c084fc]" : "text-muted-foreground")}>
                {armed ? "Press or move it…" : binding ? describeBinding(binding) : "—"}
              </span>
              <button
                type="button"
                onClick={() => {
                  controller.setUseLearned(true);
                  controller.setLearning(armed ? null : i);
                }}
                className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#c084fc] hover:bg-[#a855f7]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
              >
                {armed ? "Cancel" : binding ? "Relearn" : "Learn"}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <span>Last message: <span className="font-mono">{controller.lastMessage ?? "none yet"}</span></span>
        {controller.builtIn && controller.useLearned && (
          <button
            type="button"
            onClick={() => {
              controller.setUseLearned(false);
              controller.setLearning(null);
            }}
            className="ml-auto font-medium text-[#c084fc] hover:underline"
          >
            Use the DDJ-400 mapping
          </button>
        )}
      </div>
    </div>
  );
}

function NowNext({
  controller,
  tracks,
  title,
}: {
  controller: ControllerSync;
  tracks: LiveSyncTrack[];
  title: (position: number) => string;
}) {
  const { now, next } = controller;
  const slot = (label: string, position: number | null) => (
    <div className={cn(COHESIVE_INNER_CARD_CLASS, "min-w-0 px-3 py-2.5")} style={cohesiveSurfaceStyle()}>
      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-sm font-semibold text-foreground">
        {position != null ? title(position) : "—"}
      </p>
      <p className="truncate text-xs text-muted-foreground">{position != null ? tracks[position]?.artist : " "}</p>
    </div>
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2" aria-live="polite">
        {slot("Now playing", now)}
        {slot("Up next", next)}
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-[11px] text-muted-foreground">Manual override</span>
        <button
          type="button"
          onClick={() => controller.setNow((now ?? 1) - 1)}
          disabled={now == null || now === 0}
          className={BUTTON_CLASS}
          style={cohesiveSurfaceStyle()}
        >
          <ChevronLeft className="size-3.5" />
          Back
        </button>
        <button
          type="button"
          onClick={() => controller.setNow((now ?? -1) + 1)}
          disabled={(now ?? -1) + 1 >= tracks.length}
          className={BUTTON_CLASS}
          style={cohesiveSurfaceStyle()}
        >
          {now == null ? "Start set" : "Next"}
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function SessionLog({ controller, title }: { controller: ControllerSync; title: (position: number) => string }) {
  const { events } = controller;
  return (
    <details className="group text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground">
        <ChevronDown className="size-3 -rotate-90 transition-transform group-open:rotate-0" />
        Session log ({events.length})
      </summary>
      {events.length === 0 ? (
        <p className="mt-2 text-muted-foreground">Nothing yet. Load or play a track.</p>
      ) : (
        <ol className="mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto">
          {events.map((event, i) => (
            <li key={`${event.at}-${i}`} className="flex gap-3">
              <time className="flex-shrink-0 font-mono text-muted-foreground" dateTime={new Date(event.at).toISOString()}>
                {timeFormat.format(event.at)}
              </time>
              <span className="text-foreground/90">{describePerformEvent(event, title)}</span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
