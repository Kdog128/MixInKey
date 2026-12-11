"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { ChevronLeft, ChevronRight, ChevronsUpDown, Music } from "lucide-react";
import { ArcNodeCard } from "@/components/energy-arc/arc-node-card";
import { lineColors, nodeRing, type ArcLineMode } from "@/lib/arc-colors";
import {
  arcSlotWidth,
  bezierPath,
  bpmFromY,
  bpmTicks,
  computeYAxisRange,
  focusTarget,
  nodeX,
  scrollToReveal,
  stepFocus,
  yAt,
} from "@/lib/energy-arc";
import { mixBadge } from "@/lib/mix-badges";
import type { SetlistTrack } from "@/lib/setlist";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const GUTTER = 48;
const X_AXIS_HEIGHT = 24;
const NODE = 48;
const HIT_PAD = 6;
const LINE_STROKE = 3;
const DRAG_THRESHOLD = 4;
const FADE = 28;

interface ArcChartProps {
  tracks: SetlistTrack[];
  /** Plot height in px (the card's is fixed; the maximized view fills the screen). */
  height: number;
  lineMode: ArcLineMode;
  onBpmChange: (trackIndex: number, newBpm: number) => void;
}

function collectBpms(tracks: SetlistTrack[]): number[] {
  return tracks.flatMap((t) => [t.bpm, t.original_bpm].filter((b): b is number => b != null));
}

function keyLabel(track: SetlistTrack): string {
  return track.camelot_label || track.musical_key || "—";
}

/**
 * The scrolling Energy Arc: BPM axis on the left (fixed), one 160 px slot per
 * track (`lib/energy-arc.ts`), the line coloured by `lineMode`
 * (`lib/arc-colors.ts`), each cover ringed in its outgoing mix badge's tone.
 *
 * Covers are buttons: drag one (or focus it and press ↑/↓) to change the
 * track's BPM; hover, focus or tap it for the track card with a mini Camelot
 * wheel. ←/→ move between covers. A newly added track scrolls into view.
 */
export function ArcChart({ tracks, height, lineMode, onBpmChange }: ArcChartProps) {
  const uid = useId().replace(/:/g, "");
  const scrollRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const pendingRef = useRef<{ index: number; bpm: number } | null>(null);
  const pressRef = useRef<{ index: number; pointerId: number; y: number; dragging: boolean } | null>(null);
  const prevIdsRef = useRef<string[] | null>(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const [visibleWidth, setVisibleWidth] = useState(0);
  const [scroll, setScroll] = useState({ left: 0, max: 0 });
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [drag, setDrag] = useState<{ index: number; bpm: number; yMin: number; yMax: number } | null>(null);

  const displayTracks = useMemo(
    () => (drag ? tracks.map((t, i) => (i === drag.index ? { ...t, bpm: drag.bpm } : t)) : tracks),
    [tracks, drag]
  );

  const slot = arcSlotWidth(tracks.length, visibleWidth);
  const plotWidth = slot * tracks.length;

  const axis = useMemo(() => {
    if (drag) return { yMin: drag.yMin, yMax: drag.yMax };
    const bpms = collectBpms(tracks);
    return bpms.length ? computeYAxisRange(Math.min(...bpms), Math.max(...bpms)) : null;
  }, [tracks, drag]);

  const points = useMemo(
    () =>
      displayTracks.map((track, index) => {
        const next = displayTracks[index + 1];
        const badge = next ? mixBadge(track, next) : null;
        return {
          track,
          index,
          x: nodeX(index, slot),
          y: axis && track.bpm != null ? yAt(track.bpm, axis.yMin, axis.yMax, height) : null,
          ghostY:
            axis && track.original_bpm != null && track.bpm != null && track.original_bpm !== track.bpm
              ? yAt(track.original_bpm, axis.yMin, axis.yMax, height)
              : null,
          badge,
        };
      }),
    [displayTracks, slot, axis, height]
  );
  // Tracks without a BPM get no node, so keyboard focus moves among the drawn ones.
  const drawn = useMemo(() => points.flatMap((point) => (point.y != null ? [point.index] : [])), [points]);

  const colors = useMemo(() => lineColors(displayTracks.map((t) => t.bpm), lineMode), [displayTracks, lineMode]);

  // Visible width and scroll position.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const sync = () => {
      setVisibleWidth(el.clientWidth);
      setScroll({ left: el.scrollLeft, max: Math.max(0, el.scrollWidth - el.clientWidth) });
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    if (plotRef.current) observer.observe(plotRef.current);
    el.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, []);

  const reveal = useCallback(
    (index: number, smooth: boolean) => {
      const el = scrollRef.current;
      if (!el) return;
      const left = scrollToReveal({ index, slot, trackCount: tracks.length, visibleWidth: el.clientWidth, scrollLeft: el.scrollLeft });
      if (left !== el.scrollLeft) el.scrollTo({ left, behavior: smooth && !reducedMotion ? "smooth" : "auto" });
    },
    [slot, tracks.length, reducedMotion]
  );

  // Auto-scroll to a newly added track (one new id, set grew by one); not on first load or a loaded set.
  const ids = tracks.map((t) => t.spotify_id);
  const idsKey = ids.join("|");
  useEffect(() => {
    const prev = prevIdsRef.current;
    prevIdsRef.current = ids;
    if (!prev || ids.length !== prev.length + 1) return;
    const added = ids.findIndex((id) => !prev.includes(id));
    if (added >= 0) reveal(added, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per change of the id list
  }, [idsKey, reveal]);

  // BPM changes: one per animation frame while dragging.
  const apply = useCallback(() => {
    rafRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) onBpmChange(pending.index, pending.bpm);
  }, [onBpmChange]);

  const flush = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    apply();
  }, [apply]);

  const schedule = useCallback(
    (index: number, bpm: number) => {
      pendingRef.current = { index, bpm };
      rafRef.current ??= requestAnimationFrame(apply);
    },
    [apply]
  );

  useEffect(() => () => flush(), [flush]);

  function plotY(clientY: number): number {
    const rect = plotRef.current?.getBoundingClientRect();
    return rect ? clientY - rect.top : 0;
  }

  function onPointerDown(index: number, event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !axis) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pressRef.current = { index, pointerId: event.pointerId, y: event.clientY, dragging: false };
  }

  function onPointerMove(index: number, event: React.PointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.index !== index || press.pointerId !== event.pointerId || !axis) return;
    if (!press.dragging) {
      if (Math.abs(event.clientY - press.y) < DRAG_THRESHOLD) return;
      press.dragging = true;
      setPinnedIndex(null);
    }
    event.preventDefault();
    const range = drag ?? axis;
    const bpm = Math.max(1, bpmFromY(plotY(event.clientY), range.yMin, range.yMax, height));
    setDrag({ index, bpm, yMin: range.yMin, yMax: range.yMax });
    schedule(index, bpm);
  }

  function onPointerUp(index: number, event: React.PointerEvent<HTMLButtonElement>) {
    const press = pressRef.current;
    if (!press || press.pointerId !== event.pointerId) return;
    pressRef.current = null;
    if (press.dragging) {
      flush();
      setDrag(null);
      return;
    }
    // A tap or click: pin the card (touch has no hover).
    setFocusIndex(index);
    setPinnedIndex((current) => (current === index && event.pointerType !== "mouse" ? null : index));
  }

  function onPointerCancel() {
    if (pressRef.current?.dragging) flush();
    pressRef.current = null;
    setDrag(null);
  }

  function focusNode(target: number) {
    setFocusIndex(target);
    nodeRefs.current[target]?.focus({ preventScroll: true });
    reveal(target, true);
  }

  function onKeyDown(index: number, event: React.KeyboardEvent<HTMLButtonElement>) {
    const track = tracks[index];
    const step = event.shiftKey ? 5 : 1;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowDown":
        event.preventDefault();
        if (track.bpm == null) return;
        onBpmChange(index, Math.max(1, track.bpm + (event.key === "ArrowUp" ? step : -step)));
        return;
      case "ArrowLeft":
      case "ArrowRight":
        event.preventDefault();
        focusNode(stepFocus(drawn, index, event.key === "ArrowRight" ? 1 : -1));
        return;
      case "Home":
      case "End":
        event.preventDefault();
        if (drawn.length > 0) focusNode(event.key === "Home" ? drawn[0] : drawn[drawn.length - 1]);
        return;
      case "Escape":
        setPinnedIndex(null);
        return;
    }
  }

  // A pinned card closes on a press anywhere else.
  useEffect(() => {
    if (pinnedIndex == null) return;
    const close = (event: PointerEvent) => {
      if (!nodeRefs.current.some((node) => node?.contains(event.target as Node))) setPinnedIndex(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [pinnedIndex]);

  const safeFocus = focusTarget(drawn, focusIndex);
  const activeIndex = drag?.index ?? hoverIndex ?? pinnedIndex;
  const active = activeIndex != null ? points[activeIndex] : null;
  const canLeft = scroll.left > 1;
  const canRight = scroll.left < scroll.max - 1;
  const mask = `linear-gradient(to right, ${canLeft ? "transparent" : "#000"} 0, #000 ${FADE}px, #000 calc(100% - ${FADE}px), ${canRight ? "transparent" : "#000"} 100%)`;

  function page(direction: -1 | 1) {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(slot, el.clientWidth - slot), behavior: reducedMotion ? "auto" : "smooth" });
  }

  return (
    <div className="relative flex w-full min-w-0" style={{ height: height + X_AXIS_HEIGHT }}>
      <svg width={GUTTER} height={height} className="flex-shrink-0" aria-hidden="true" data-axis-min={axis?.yMin} data-axis-max={axis?.yMax}>
        <text x={4} y={14} fill="rgba(148,163,184,0.55)" fontSize={11} fontWeight={500} style={{ fontFamily: "var(--font-sans)" }}>
          BPM
        </text>
        {axis &&
          bpmTicks(axis.yMin, axis.yMax).map((tick) => (
            <text
              key={tick}
              x={GUTTER - 8}
              y={yAt(tick, axis.yMin, axis.yMax, height)}
              textAnchor="end"
              dominantBaseline="middle"
              fill="rgba(148,163,184,0.85)"
              fontSize={13}
              fontWeight={500}
              style={{ fontFamily: "var(--font-mono)" }}
            >
              {tick}
            </text>
          ))}
      </svg>

      <div
        ref={scrollRef}
        className="energy-arc-scroll relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
        style={{ maskImage: mask, WebkitMaskImage: mask }}
      >
        <div
          ref={plotRef}
          role="group"
          aria-label={`Energy arc: ${tracks.length} tracks. Arrow keys move between covers; up and down change BPM.`}
          className="relative select-none"
          style={{ width: plotWidth, height: height + X_AXIS_HEIGHT }}
        >
          <svg width={plotWidth} height={height} className="absolute inset-x-0 top-0 block" aria-hidden="true">
            <defs>
              {points.slice(0, -1).map((from, i) => (
                <linearGradient key={i} id={`${uid}-seg-${i}`} gradientUnits="userSpaceOnUse" x1={from.x} x2={points[i + 1].x} y1={0} y2={0}>
                  <stop offset="0%" stopColor={colors[i]} />
                  <stop offset="100%" stopColor={colors[i + 1]} />
                </linearGradient>
              ))}
            </defs>

            {axis &&
              bpmTicks(axis.yMin, axis.yMax).map((tick) => {
                const y = yAt(tick, axis.yMin, axis.yMax, height);
                return <line key={tick} x1={0} y1={y} x2={plotWidth} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />;
              })}

            {points.slice(0, -1).map((from, i) => {
              const to = points[i + 1];
              if (from.y == null || to.y == null) return null;
              return (
                <path
                  key={`seg-${from.track.spotify_id}-${to.track.spotify_id}`}
                  data-arc-segment={i}
                  data-from-color={colors[i]}
                  d={bezierPath(from.x, from.y, to.x, to.y)}
                  fill="none"
                  stroke={`url(#${uid}-seg-${i})`}
                  strokeWidth={LINE_STROKE}
                  strokeLinecap="round"
                  opacity={0.95}
                />
              );
            })}

            {points.map(({ track, x, ghostY }) =>
              ghostY != null ? (
                <rect key={`ghost-${track.spotify_id}`} x={x - 6} y={ghostY - 3} width={12} height={6} rx={1} fill="#fff" fillOpacity={0.8} />
              ) : null
            )}
          </svg>

          {points.map(({ track, index, x, y, badge }) => {
            if (y == null) return null;
            const isActive = activeIndex === index;
            const isDragging = drag?.index === index;
            const { ring, glow } = nodeRing(badge?.tone ?? null);
            return (
              <button
                key={track.spotify_id}
                ref={(el) => {
                  nodeRefs.current[index] = el;
                }}
                type="button"
                data-arc-node={index}
                data-ring-tone={badge?.tone ?? "none"}
                tabIndex={index === safeFocus ? 0 : -1}
                aria-label={`${index + 1}. ${track.name} by ${track.artist}, ${track.bpm} BPM, ${keyLabel(track)}${badge ? `. Next: ${badge.label}` : ""}. Up and down arrows change BPM.`}
                className={cn(
                  "group/node absolute z-10 cursor-ns-resize touch-none rounded-lg outline-none",
                  "focus-visible:ring-2 focus-visible:ring-[#a855f7]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                )}
                style={{ left: x - NODE / 2 - HIT_PAD, top: y - NODE / 2 - HIT_PAD, padding: HIT_PAD }}
                onPointerDown={(e) => onPointerDown(index, e)}
                onPointerMove={(e) => onPointerMove(index, e)}
                onPointerUp={(e) => onPointerUp(index, e)}
                onPointerCancel={onPointerCancel}
                onMouseEnter={() => !drag && setHoverIndex(index)}
                onMouseLeave={() => !drag && setHoverIndex(null)}
                onFocus={() => {
                  setFocusIndex(index);
                  if (!pressRef.current) setPinnedIndex(index);
                }}
                onBlur={() => setPinnedIndex((current) => (current === index ? null : current))}
                onKeyDown={(e) => onKeyDown(index, e)}
              >
                <span
                  className="relative block overflow-hidden rounded-md transition-shadow duration-150"
                  style={{
                    width: NODE,
                    height: NODE,
                    boxShadow: [
                      `0 0 0 2px ${ring}`,
                      isActive || isDragging ? `0 0 0 5px rgba(168,85,247,${isDragging ? 0.75 : 0.45})` : null,
                      `0 0 ${isDragging ? 18 : 10}px ${glow}`,
                    ]
                      .filter(Boolean)
                      .join(", "),
                  }}
                >
                  {track.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={track.image} alt="" width={NODE} height={NODE} draggable={false} className="block size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center bg-muted">
                      <Music className="size-5 text-muted-foreground" />
                    </span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  data-arc-handle
                  className={cn(
                    "absolute bottom-0 left-1/2 flex h-4 w-6 -translate-x-1/2 items-center justify-center rounded-full border bg-zinc-950/90 transition-colors",
                    isDragging || isActive
                      ? "border-[#a855f7]/80 text-[#e9d5ff]"
                      : "border-white/20 text-white/70 group-hover/node:border-[#a855f7]/60 group-hover/node:text-[#e9d5ff]"
                  )}
                >
                  <ChevronsUpDown className="size-3" strokeWidth={2.5} />
                </span>
              </button>
            );
          })}

          {points.map(({ track, index, x }) => (
            <span
              key={`x-${track.spotify_id}`}
              className="absolute -translate-x-1/2 whitespace-nowrap text-[11px] font-mono font-medium text-muted-foreground/80"
              style={{ left: x, top: height + 4 }}
              aria-hidden="true"
            >
              {index + 1}
              <span className="ml-1.5 text-muted-foreground/60">{keyLabel(track)}</span>
            </span>
          ))}
        </div>
      </div>

      {canLeft && <ScrollButton side="left" onClick={() => page(-1)} style={{ left: GUTTER + 4, top: 2 }} />}
      {canRight && <ScrollButton side="right" onClick={() => page(1)} style={{ right: 4, top: 2 }} />}

      <Tooltip.Root open={active != null && active.y != null}>
        <Tooltip.Portal>
          <Tooltip.Positioner
            anchor={() => (activeIndex != null ? (nodeRefs.current[activeIndex] ?? null) : null)}
            side="top"
            sideOffset={10}
            collisionPadding={12}
            className="z-[200]"
          >
            <Tooltip.Popup className="pointer-events-none outline-none">
              {active && (
                <ArcNodeCard
                  track={active.track}
                  next={displayTracks[active.index + 1] ?? null}
                  badge={active.badge}
                  position={active.index + 1}
                  dragging={drag?.index === active.index}
                />
              )}
            </Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    </div>
  );
}

function ScrollButton({ side, onClick, style }: { side: "left" | "right"; onClick: () => void; style: React.CSSProperties }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={onClick}
      aria-label={side === "left" ? "Scroll the arc back" : "Scroll the arc on"}
      className="absolute z-20 flex size-8 items-center justify-center rounded-full border border-border bg-zinc-950/85 text-muted-foreground shadow-lg backdrop-blur-sm transition-colors hover:border-[#a855f7]/50 hover:text-[#c084fc]"
      style={style}
    >
      <Icon className="size-4" />
    </button>
  );
}
