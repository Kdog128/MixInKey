"use client";

import { useEffect, useRef, useState } from "react";
import { Sofa } from "lucide-react";
import { ChillMode } from "@/components/chill-mode/chill-mode";
import { ReactionMeter } from "@/components/requests/reaction-meter";
import { RequestQueue } from "@/components/requests/request-queue";
import { useGuestRequests } from "@/components/requests/use-guest-requests";
import { useChillSession } from "@/lib/chill/use-chill-session";
import { enterFullscreen } from "@/lib/perform/use-screen";
import { parsePerformMode, type LaunchMode } from "@/lib/perform-pick";
import { snapshotTrack } from "@/lib/perform/model";
import { playingIndex, requestStep } from "@/lib/perform/state";
import type { SetlistTrack } from "@/lib/setlist";
import { resumeAudio } from "@/lib/visualizer/audio";
import { SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

/**
 * The launcher's way into Chill mode for the picked set: "Start Chill mode"
 * (full screen; the click also lets the browser play audio, and the music
 * starts at once) or "Resume Chill mode" while its session runs. Owns the
 * Chill session (`useChillSession`, separate from the set's Perform session)
 * and keeps `mode=chill` in the URL, so the phone's back gesture returns to
 * the launcher and a reload goes back in. Guest requests ride the Chill
 * session (`useGuestRequests`, now playing always shown to guests — nobody
 * is hiding track IDs at a house party): accepted ones join the queue at
 * their best slot, and the crowd's taps show on a meter in the side panel.
 */
export function ChillLauncher({
  set,
  pickKey,
  startOpen,
  href,
}: {
  set: { title: string; source: string; tracks: SetlistTrack[]; gigId: string | null; setlistId: string | null };
  pickKey: string;
  startOpen: boolean;
  href: (mode: LaunchMode | null) => string;
}) {
  const session = useChillSession({ key: pickKey, tracks: set.tracks, gigId: set.gigId, setlistId: set.setlistId });
  const { state, act } = session;
  const [open, setOpen] = useState(startOpen);
  const pushed = useRef(false);
  const playing = playingIndex(state);
  const live = playing != null && state.endedAt == null;
  // Guests' phones reach the session through the server: it must be saved there first.
  const onServer = playing != null && session.log.status === "saved" && session.log.pending === 0;
  const requests = useGuestRequests({
    sessionId: session.sessionId,
    ready: onServer,
    now: live ? { position: playing, track: snapshotTrack(state.order[playing]), show: true } : null,
    playingRequest: live ? (state.order[playing].request?.id ?? null) : null,
  });

  useEffect(() => {
    const onPop = () => setOpen(parsePerformMode(Object.fromEntries(new URLSearchParams(window.location.search))) === "chill");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function enter() {
    enterFullscreen();
    void resumeAudio();
    if (state.endedAt != null) session.restart();
    if (playing == null || state.endedAt != null) act({ type: "next" });
    window.history.pushState(null, "", href("chill"));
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
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <button type="button" onClick={enter} className={cn(SECONDARY_BUTTON_CLASS, "h-10 px-4")} style={cohesiveSurfaceStyle()}>
          <Sofa className="size-4" />
          {live ? "Resume Chill mode" : "Start Chill mode"}
        </button>
        <p className="text-xs text-muted-foreground" role="status">
          {live
            ? `Chilling since ${timeFormat.format(state.starts[0])} · ${playing + 1} played`
            : "No mixing: the set’s previews play, the visuals fill the screen, compatible tracks keep it rolling."}
        </p>
      </div>
      <ChillMode
        open={open}
        onExit={exit}
        title={set.title}
        source={set.source}
        session={session}
        gigId={set.gigId}
        requestUrl={requests.url}
        requests={
          <div className="flex flex-col gap-3">
            {requests.url && live && <ReactionMeter counts={requests.reactions} />}
            <RequestQueue requests={requests} ready={onServer} order={state.order} from={state.starts.length} qrOnScreen onAccept={(request, fit) => act(requestStep(request, fit))} />
          </div>
        }
      />
    </>
  );
}
