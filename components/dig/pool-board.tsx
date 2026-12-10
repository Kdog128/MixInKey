"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import { Layers, Loader2, X } from "lucide-react";
import { BenchTrackRow, PoolTrackRow } from "@/components/dig/dig-track-row";
import { PoolToolbar } from "@/components/dig/pool-toolbar";
import { TransitionBadge } from "@/components/mix-badges";
import type { BenchTrack, DigView, PoolTrack, Reaction } from "@/lib/dig/model";
import type { PoolSort } from "@/lib/dig/sort";
import { DIGGING_COPY, dropIndex, skeletonRows } from "@/lib/dig/view";
import { EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const BENCH_PREFIX = "bench:";

export interface PoolActions {
  busy: string | null;
  highlight: string | null;
  react: (trackId: string, reaction: Reaction | null) => void;
  lock: (trackId: string, locked: boolean) => void;
  promote: (trackId: string, index?: number) => void;
  move: (from: number, to: number) => void;
  sort: (by: PoolSort) => void;
}

function EmptyPool({ dig }: { dig: DigView }) {
  const run = dig.run;
  if (run?.active) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[#a855f7]/40 px-6 py-12 text-center">
        <Loader2 className="size-6 animate-spin text-[#c084fc]" aria-hidden="true" />
        <p className="text-sm font-semibold text-foreground">Digging…</p>
        <p className="max-w-md text-xs leading-relaxed text-muted-foreground">{DIGGING_COPY}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
      <p className="text-sm text-muted-foreground">
        {run?.status === "failed" ? run.error ?? "Nothing verified. Check the research log, then re-dig." : "No pool yet. Build the 50 to start research."}
      </p>
    </div>
  );
}

function Bench({
  dig,
  actions,
  open,
  onClose,
}: {
  dig: DigView;
  actions: PoolActions;
  open: boolean;
  onClose: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!open) return;
    heading.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filling = dig.refilling || Boolean(dig.run?.active);
  return (
    <>
      {open && <button type="button" aria-label="Close the bench" onClick={onClose} className="fixed inset-0 z-[44] bg-black/60 backdrop-blur-sm lg:hidden" />}
      <aside
        aria-labelledby="bench-title"
        className={cn(
          "flex-col gap-3 lg:sticky lg:top-6 lg:flex lg:max-h-[calc(100vh-3rem)]",
          PAGE_SECTION_CARD_CLASS,
          open
            ? "fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-[45] flex max-h-[75vh] rounded-b-none bg-popover lg:static lg:z-auto lg:rounded-2xl"
            : "hidden"
        )}
        style={cohesiveCardStyle()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="bench-title" ref={heading} tabIndex={-1} className="flex items-center gap-2 text-sm font-semibold text-foreground outline-none">
              Might also work
              <span className="font-mono text-xs font-normal text-muted-foreground">{dig.bench.length}</span>
              {dig.refilling && <Loader2 className="size-3.5 animate-spin text-[#60a5fa]" aria-label="Refilling" />}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              <span className="hidden lg:inline">Drag into the pool or tap + Pool. </span>
              <span className="lg:hidden">Tap + Pool to swap one in. </span>
              Replacements come from here, ranked by your 🔥 and 🧊.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the bench"
            className="flex size-10 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground lg:hidden"
          >
            <X className="size-5" />
          </button>
        </div>
        <Droppable droppableId="bench" isDropDisabled getContainerForClone={() => document.body} renderClone={(provided, snapshot, rubric) => (
          <div ref={provided.innerRef} {...provided.draggableProps} className="w-[340px]">
            <BenchTrackRow track={dig.bench[rubric.source.index]} index={rubric.source.index} dragHandle={provided.dragHandleProps} dragging={snapshot.isDragging} onPromote={() => undefined} />
          </div>
        )}>
          {(provided) => (
            <ul ref={provided.innerRef} {...provided.droppableProps} aria-label="Bench" className="scrollbar-hide -mx-1 flex min-h-16 flex-col gap-2 overflow-y-auto px-1 pb-1">
              {dig.bench.length === 0 && (
                <li className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                  {filling ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      Filling…
                    </>
                  ) : (
                    "Empty. React to a few tracks and the bench refills."
                  )}
                </li>
              )}
              {dig.bench.map((track: BenchTrack, index) => (
                <Draggable key={track.id} draggableId={`${BENCH_PREFIX}${track.id}`} index={index}>
                  {(drag) => (
                    <li ref={drag.innerRef} {...drag.draggableProps}>
                      <BenchTrackRow
                        track={track}
                        index={index}
                        dragHandle={drag.dragHandleProps}
                        busy={actions.busy === track.id}
                        onPromote={() => actions.promote(track.id)}
                      />
                    </li>
                  )}
                </Draggable>
              ))}
              {provided.placeholder}
            </ul>
          )}
        </Droppable>
      </aside>
    </>
  );
}

/**
 * The pool of 50 and its bench: sort + Transitions toolbar, the drag-ordered
 * pool (rows stream in while research runs, with skeletons under them), the
 * bench as a sticky column on desktop and a bottom sheet behind a "Bench (n)"
 * pill on phones. Drops from the bench promote into that slot.
 */
/** `share`: extra toolbar controls (the gig page's Share button). */
export function PoolBoard({ dig: live, actions, share }: { dig: DigView; actions: PoolActions; share?: React.ReactNode }) {
  // While a track is dragged the board keeps showing the dig as it was when the drag started: the drag library doesn't
  // re-measure mid-drag, so rows streaming in from a dig or refill would make the drop land in the wrong slot.
  const [held, setHeld] = useState<DigView | null>(null);
  const dig = held ?? live;
  const [sortBy, setSortBy] = useState<PoolSort>("current");
  const [transitions, setTransitions] = useState(dig.pool_ordered);
  const [benchOpen, setBenchOpen] = useState(false);
  const closeBench = useCallback(() => setBenchOpen(false), []);
  const skeletons = skeletonRows(dig.run, dig.pool.length);

  /** The drop, made on the board as shown, applied to the pool as it is now. */
  function onDragEnd(result: DropResult) {
    setHeld(null);
    const { source, destination, draggableId } = result;
    if (!destination || destination.droppableId !== "pool") return;
    if (source.droppableId === "pool") {
      const track = dig.pool[source.index];
      const from = track ? live.pool.findIndex((t) => t.id === track.id) : -1;
      if (from < 0) return;
      setSortBy("current");
      actions.move(from, dropIndex(dig.pool, live.pool, destination.index, track.id));
    } else if (draggableId.startsWith(BENCH_PREFIX)) {
      actions.promote(draggableId.slice(BENCH_PREFIX.length), dropIndex(dig.pool, live.pool, destination.index));
    }
  }

  const row = (track: PoolTrack, index: number, dragHandle: Parameters<typeof PoolTrackRow>[0]["dragHandle"], dragging = false) => (
    <PoolTrackRow
      track={track}
      index={index}
      dragHandle={dragHandle}
      dragging={dragging}
      highlight={actions.highlight === track.id}
      busy={actions.busy === track.id}
      onReact={(reaction) => actions.react(track.id, reaction)}
      onLock={(locked) => actions.lock(track.id, locked)}
    />
  );

  return (
    <DragDropContext onDragStart={() => setHeld(live)} onDragEnd={onDragEnd}>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="pool-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex min-w-0 flex-col gap-3 px-3 sm:px-5")} style={cohesiveCardStyle()}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 sm:px-0">
            <h2 id="pool-title" className={EYEBROW_CLASS}>
              Track pool · {dig.pool.length}/{dig.counts.target}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <PoolToolbar
                sort={sortBy}
                onSort={(by) => {
                  setSortBy(by);
                  actions.sort(by);
                  if (by !== "current") setTransitions(true);
                }}
                transitions={transitions}
                onTransitions={setTransitions}
                disabled={dig.pool.length < 2}
              />
              {share}
            </div>
          </div>
          {dig.pool.length === 0 ? (
            <EmptyPool dig={dig} />
          ) : (
            <Droppable
              droppableId="pool"
              getContainerForClone={() => document.body}
              renderClone={(provided, snapshot, rubric) => (
                <div ref={provided.innerRef} {...provided.draggableProps} className="w-[min(56rem,calc(100vw-2rem))]">
                  {row(dig.pool[rubric.source.index], rubric.source.index, provided.dragHandleProps, snapshot.isDragging)}
                </div>
              )}
            >
              {(provided, snapshot) => (
                <ol
                  ref={provided.innerRef}
                  {...provided.droppableProps}
                  aria-label="Track pool"
                  className={cn("flex flex-col rounded-xl transition-shadow", snapshot.isDraggingOver && snapshot.draggingFromThisWith == null && "ring-2 ring-dashed ring-[#a855f7]/50")}
                >
                  {dig.pool.map((track, index) => (
                    <Draggable key={track.id} draggableId={track.id} index={index}>
                      {(drag, dragSnapshot) => (
                        <li ref={drag.innerRef} {...drag.draggableProps} className="pb-2">
                          {row(track, index, drag.dragHandleProps)}
                          {transitions && !dragSnapshot.isDragging && dig.pool[index + 1] && (
                            <TransitionBadge from={track} to={dig.pool[index + 1]} className="pt-2" />
                          )}
                        </li>
                      )}
                    </Draggable>
                  ))}
                  {provided.placeholder}
                  {Array.from({ length: skeletons }, (_, i) => (
                    <li key={`skeleton-${i}`} aria-hidden="true" className="mb-2 h-[4.75rem] animate-pulse rounded-xl border border-border bg-white/[0.03] motion-reduce:animate-none" />
                  ))}
                </ol>
              )}
            </Droppable>
          )}
        </section>

        <Bench dig={dig} actions={actions} open={benchOpen} onClose={closeBench} />
      </div>

      {!benchOpen && (
        <button
          type="button"
          onClick={() => setBenchOpen(true)}
          className="fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom)+var(--preview-bar-height,0px))] z-30 inline-flex h-12 items-center gap-2 rounded-full border border-[#a855f7]/50 bg-zinc-950/90 px-4 text-sm font-semibold text-[#d8b4fe] shadow-[0_0_24px_rgba(168,85,247,0.35)] backdrop-blur-md transition-colors hover:bg-[#a855f7]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 lg:hidden"
        >
          <Layers className="size-4" />
          Bench ({dig.bench.length})
          {dig.refilling && <Loader2 className="size-3.5 animate-spin" aria-label="Refilling" />}
        </button>
      )}
    </DragDropContext>
  );
}
