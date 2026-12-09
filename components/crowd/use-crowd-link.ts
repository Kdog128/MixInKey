"use client";

/**
 * The DJ screen's side of the crowd screen on this device (React): a
 * `BroadcastChannel` named after the set (`crowdChannelName(link)`, the
 * set's pick key) carrying `lib/crowd/protocol.ts` messages.
 *
 * - Sends the crowd's view (`crowdState`) whenever it changes, to every
 *   crowd screen's hello, and with every heartbeat (`HEARTBEAT_MS`; it also
 *   moves the "you are here" marker), and says bye when the window goes.
 * - Counts the crowd screens it hears (`djLink`): the "connected" status in
 *   Perform mode and on the launcher.
 * - `openScreen` opens the crowd screen as a popup (or brings it back).
 * - `snapshot` / `changeKey` feed the link to another device
 *   (`use-remote-crowd.ts`).
 *
 * Used by the launcher's `PerformSession`. Key exports: `useCrowdLink`,
 * `CrowdLinkApi`, `openCrowdScreen`.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { crowdChannelName, crowdState, djLink, HEARTBEAT_MS, parseCrowdMessage, type CrowdMessage, type CrowdState } from "@/lib/crowd/protocol";
import type { PerformState } from "@/lib/perform/state";
import type { BeatClock } from "@/lib/visualizer/clock";
import type { VisualizerSettings } from "@/lib/visualizer/settings";

/** Opens (or focuses) the crowd screen for `link` in its own window. */
export function openCrowdScreen(link: string): boolean {
  const popup = window.open(`/perform/crowd?link=${encodeURIComponent(link)}`, `mixinkey-crowd-${link}`, "popup=yes,width=1280,height=720");
  popup?.focus();
  return popup != null;
}

export function useCrowdLink({
  link,
  state,
  clock,
  visuals,
  showTrack,
  requestUrl = null,
}: {
  link: string;
  state: PerformState;
  clock: BeatClock | null;
  visuals: VisualizerSettings;
  showTrack: boolean;
  requestUrl?: string | null;
}) {
  const id = useMemo(() => crypto.randomUUID(), []);
  const [screens, dispatch] = useReducer(djLink, {});
  const channel = useRef<BroadcastChannel | null>(null);
  const rev = useRef(0);
  const latest = useRef({ state, clock, visuals, showTrack, requestUrl });
  useEffect(() => {
    latest.current = { state, clock, visuals, showTrack, requestUrl };
  });

  const snapshot = useCallback((): CrowdState => {
    const { state: s, ...options } = latest.current;
    return crowdState(s, Date.now(), { ...options, rev: ++rev.current });
  }, []);

  const send = useCallback(
    (type: "state" | "bye") => {
      const message: CrowdMessage = type === "state" ? { type, from: "dj", id, at: Date.now(), state: snapshot() } : { type, from: "dj", id, at: Date.now() };
      channel.current?.postMessage(message);
    },
    [id, snapshot]
  );

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel(crowdChannelName(link));
    channel.current = bc;
    bc.onmessage = (event) => {
      const message = parseCrowdMessage(event.data);
      if (!message || message.from !== "crowd") return;
      dispatch({ type: "message", message, at: Date.now() });
      if (message.type === "hello") send("state");
    };
    // Announce: crowd screens left open from before (a reload, "Perform it again") pair at once.
    send("state");
    const heartbeat = window.setInterval(() => {
      send("state");
      dispatch({ type: "tick", at: Date.now() });
    }, HEARTBEAT_MS);
    const bye = () => send("bye");
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      window.clearInterval(heartbeat);
      bye();
      bc.close();
      channel.current = null;
    };
  }, [link, send]);

  // Every change the crowd can see goes out at once (`changeKey` is what the remote link publishes on too).
  const track = state.order[state.starts.length - 1]?.key ?? null;
  const changeKey = [track, state.endedAt, clock?.bpm, clock?.origin, visuals.preset, visuals.source, visuals.safe, showTrack, requestUrl].join("|");
  useEffect(() => {
    send("state");
  }, [send, changeKey]);

  const count = Object.keys(screens).length;
  const openScreen = useCallback(() => openCrowdScreen(link), [link]);
  return { screens: count, openScreen, snapshot, changeKey };
}

export type CrowdLinkApi = ReturnType<typeof useCrowdLink>;
