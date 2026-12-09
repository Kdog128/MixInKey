"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MonitorUp, Music, Pencil, Play } from "lucide-react";
import { ChillLauncher } from "@/components/chill-mode/chill-launcher";
import { CrowdControls, CrowdStatus } from "@/components/crowd/crowd-controls";
import { RemoteCrowdControls } from "@/components/crowd/remote-crowd";
import { useCrowdLink } from "@/components/crowd/use-crowd-link";
import { useRemoteCrowd } from "@/components/crowd/use-remote-crowd";
import { useGuestRequests } from "@/components/requests/use-guest-requests";
import { LiveSyncPanel } from "@/components/perform/live-sync-panel";
import { PerformMode } from "@/components/perform-mode/perform-mode";
import { TapTempo } from "@/components/tap-tempo";
import { usePerformVisuals } from "@/components/visualizer/use-perform-visuals";
import { formatGigTimes, type Gig } from "@/lib/gigs/model";
import { snapshotTrack } from "@/lib/perform/model";
import { playingIndex, upNextIndex, type PerformTrack } from "@/lib/perform/state";
import { usePerformSession } from "@/lib/perform/use-perform-session";
import { enterFullscreen } from "@/lib/perform/use-screen";
import { parsePerformMode, type LaunchMode } from "@/lib/perform-pick";
import { formatSetDuration, type SetlistTrack } from "@/lib/setlist";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface PerformSet {
  title: string;
  /** Where the set comes from, e.g. "Gig · Blue Light Friday". */
  source: string;
  tracks: SetlistTrack[];
  /** The working set can be edited in the Set Planner. */
  editable: boolean;
  /** The gig the set belongs to (for its times), when this browser has it. */
  gig: Gig | null;
  /** The gig's id even when its details didn't load (the working set's link): its pool feeds off-plan picks. */
  gigId: string | null;
  /** The saved set, for the perform log. */
  setlistId: string | null;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

/**
 * One set at the decks: its perform session (`usePerformSession` — the set
 * state, the perform log and the controller), shown two ways on the same
 * session. Here on the launcher: the phases 10–18 track's Live sync panel
 * (rendered as is) and the running order with played / playing / up next
 * marked. And full-screen Perform mode (`components/perform-mode/`), opened
 * with "Start Perform mode" (in the browser's full screen) and kept in the
 * URL (`mode=perform`) so the phone's back gesture returns here and a reload
 * goes back in. The set's visuals (`usePerformVisuals`) and its crowd screen
 * link (`useCrowdLink`, "Open crowd screen" here and in Perform mode) live
 * here too, so a crowd screen stays paired while the DJ is on the launcher,
 * and so do guest requests (`useGuestRequests`: the request page's link,
 * what guests see playing, the queue and the crowd's taps).
 * Chill mode on the same set is its own session (`ChillLauncher`).
 * The launcher remounts this per set.
 */
export function PerformSession({
  set,
  pickKey,
  startMode,
  href,
}: {
  set: PerformSet;
  pickKey: string;
  startMode: LaunchMode | null;
  href: (mode: LaunchMode | null) => string;
}) {
  const { tracks } = set;
  const session = usePerformSession({ key: pickKey, tracks, gigId: set.gigId, setlistId: set.setlistId });
  const { state, controller } = session;
  const visuals = usePerformVisuals(state);
  const [open, setOpen] = useState(startMode === "perform");
  const pushed = useRef(false);
  const playing = playingIndex(state);
  const next = upNextIndex(state);
  const live = playing != null && state.endedAt == null;
  // Links to other devices (crowd screens, guests' phones) need the session on the server: the set started and its log saved.
  const onServer = playing != null && session.log.status === "saved" && session.log.pending === 0;
  const nowTrack = live ? state.order[playing] : null;
  const requests = useGuestRequests({
    sessionId: session.sessionId,
    ready: onServer,
    now: nowTrack ? { position: playing!, track: snapshotTrack(nowTrack), show: visuals.choice.showTrack } : null,
    playingRequest: nowTrack?.request?.id ?? null,
  });
  const crowd = useCrowdLink({ link: pickKey, state, clock: visuals.clock, visuals: visuals.choice, showTrack: visuals.choice.showTrack, requestUrl: requests.url });
  const remote = useRemoteCrowd({ sessionId: session.sessionId, ready: onServer, snapshot: crowd.snapshot, changeKey: crowd.changeKey });
  const times = set.gig ? formatGigTimes(set.gig) : null;

  useEffect(() => {
    const onPop = () => setOpen(parsePerformMode(Object.fromEntries(new URLSearchParams(window.location.search))) === "perform");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function enter() {
    enterFullscreen();
    window.history.pushState(null, "", href("perform"));
    pushed.current = true;
    setOpen(true);
  }

  function exit() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    setOpen(false);
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", href(null));
    }
  }

  return (
    <>
      <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-5")} style={cohesiveCardStyle()} aria-labelledby="perform-set-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-muted-foreground">{set.source}</p>
            <h2 id="perform-set-title" className="gradient-flow-text truncate text-lg font-bold tracking-tight">
              {set.title}
            </h2>
            <p className="text-xs text-muted-foreground">
              {tracks.length} {tracks.length === 1 ? "track" : "tracks"} · about {formatSetDuration(tracks.length)}
              {times && ` · ${times}`}
            </p>
          </div>
          {set.editable && (
            <Link href="/setlist" className={cn(SECONDARY_BUTTON_CLASS, "py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
              <Pencil className="size-3.5" />
              Edit in the Set Planner
            </Link>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <button type="button" onClick={enter} className={cn(ACCENT_BUTTON_CLASS, "h-12 px-5 text-base")}>
            <Play className="size-4" />
            {live ? "Resume Perform mode" : "Start Perform mode"}
          </button>
          <p className="text-xs text-muted-foreground" role="status">
            {live
              ? `Live since ${timeFormat.format(state.starts[0])} · track ${playing + 1} of ${state.order.length}`
              : "Full screen, big type, the mix cue and live pacing. Keeps the screen awake."}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <button type="button" onClick={crowd.openScreen} className={cn(SECONDARY_BUTTON_CLASS, "h-10 px-4")} style={cohesiveSurfaceStyle()}>
            <MonitorUp className="size-4" />
            Open crowd screen
          </button>
          <p className="text-xs text-muted-foreground">
            <CrowdStatus screens={crowd.screens} className="mr-1.5 text-foreground/80" />
            The live visualizer for the room, in a second window.
          </p>
        </div>
        <ChillLauncher set={set} pickKey={pickKey} startOpen={startMode === "chill"} href={href} />
        <div className="border-t border-border/50 pt-5">
          <LiveSyncPanel controller={controller} tracks={state.order} />
        </div>
      </section>

      <section className={cn(PAGE_SECTION_CARD_CLASS, "p-0 md:p-0")} style={cohesiveCardStyle()} aria-labelledby="running-order-title">
        <h2 id="running-order-title" className="border-b border-border/50 px-5 pt-5 pb-3 text-sm font-semibold tracking-wide text-foreground md:px-6">
          Running order
        </h2>
        <ol className="flex flex-col gap-1.5 p-3 sm:p-4">
          {state.order.map((track, position) => (
            <RunningOrderRow
              key={track.key}
              track={track}
              position={position}
              mark={position === playing ? "Playing" : position === next ? "Next" : playing != null && position < playing ? "Played" : null}
            />
          ))}
        </ol>
      </section>

      <PerformMode
        open={open}
        onExit={exit}
        title={set.title}
        source={set.source}
        session={session}
        gigId={set.gigId}
        gig={set.gig}
        visuals={visuals}
        crowd={
          <CrowdControls
            screens={crowd.screens}
            onOpen={crowd.openScreen}
            showTrack={visuals.choice.showTrack}
            onShowTrack={(showTrack) => visuals.update({ showTrack })}
            remote={<RemoteCrowdControls remote={remote} ready={onServer} />}
          />
        }
        crowdScreens={{ local: crowd.screens, remote: remote.screens }}
        requests={requests}
        requestsReady={onServer}
      />
    </>
  );
}

function RunningOrderRow({ track, position, mark }: { track: PerformTrack; position: number; mark: "Playing" | "Next" | "Played" | null }) {
  const live = mark === "Playing";
  return (
    <li
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "flex min-w-0 items-center gap-3 px-3 py-2",
        live && "border-[#a855f7]/60 shadow-[0_0_18px_rgba(168,85,247,0.25)]",
        mark === "Played" && "opacity-60"
      )}
      style={cohesiveSurfaceStyle()}
      aria-current={live ? "true" : undefined}
    >
      <span className="w-5 flex-shrink-0 text-right font-mono text-xs text-muted-foreground">{position + 1}</span>
      {track.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote cover art, same as the Set Planner rows
        <img src={track.image} alt="" className="size-9 flex-shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex size-9 flex-shrink-0 items-center justify-center rounded-md bg-zinc-900">
          <Music className="size-4 text-muted-foreground" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{track.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {track.artist}
          {track.off_plan && " · off-plan"}
        </span>
      </span>
      {mark && (
        <span
          className={cn(
            "hidden flex-shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider sm:inline",
            live ? "border-[#a855f7]/50 bg-[#a855f7]/15 text-[#c084fc]" : "border-border text-muted-foreground"
          )}
        >
          {mark}
        </span>
      )}
      <span className="w-14 flex-shrink-0 text-right font-mono text-xs text-foreground/90">
        <TapTempo bpm={track.bpm} title={track.name}>
          {track.bpm != null ? `${Math.round(track.bpm)} BPM` : "—"}
        </TapTempo>
      </span>
      <span className="w-8 flex-shrink-0 text-center font-mono text-xs font-semibold text-foreground">{track.camelot_label ?? "—"}</span>
    </li>
  );
}
