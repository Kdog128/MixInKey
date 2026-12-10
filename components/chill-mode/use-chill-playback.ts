"use client";

/**
 * Chill mode's music as React state: the playback engine
 * (`lib/chill/playback.ts` — previews today; the Spotify Web Playback SDK
 * behind `NEXT_PUBLIC_SPOTIFY_PLAYBACK` once a Spotify sign-in can stream,
 * `lib/chill/spotify.ts`), playing `track` from its start whenever it
 * changes, fetching `next` ahead, and calling `onEnded` when it finishes —
 * or, when a track has nothing to play, after `NO_AUDIO_MS` so the party
 * moves on. If `onEnded` can't move on (nothing queued), the status is
 * `ended` and `onEnded` runs again as soon as a `next` track is queued.
 *
 * Key exports: `useChillPlayback`, `ChillPlayback`, `ChillStatus`,
 * `NO_AUDIO_MS`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { choosePlayback, PreviewPlayback, type PlaybackEngine, type PlaybackStatus, type PlaybackTrack } from "@/lib/chill/playback";
import { connectSpotifyPlayback, spotifyPlaybackFlag, spotifyPlaybackToken } from "@/lib/chill/spotify";

/** A track with nothing to play shows for this long, then the queue moves on. */
export const NO_AUDIO_MS = 3000;

/** The engine's status, or `ended`: the track finished with nothing queued after it. */
export type ChillStatus = PlaybackStatus | "ended";

/** `onEnded` moves the queue on and says whether it could. */
export function useChillPlayback({ active, track, next, onEnded }: { active: boolean; track: (PlaybackTrack & { key: string }) | null; next: PlaybackTrack | null; onEnded: () => boolean }) {
  const [engine, setEngine] = useState<PlaybackEngine | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [status, setStatus] = useState<PlaybackStatus>("idle");
  /** The track that finished with nothing queued after it. */
  const [endedKey, setEndedKey] = useState<string | null>(null);
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  });

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let made: PlaybackEngine | null = null;
    const use = (next: PlaybackEngine) => {
      if (cancelled) return next.destroy();
      made = next;
      setEngine(next);
    };
    void (async () => {
      const choice = choosePlayback({ flag: spotifyPlaybackFlag(), token: spotifyPlaybackFlag() ? await spotifyPlaybackToken() : null });
      if (choice.kind === "spotify") {
        const connected = await connectSpotifyPlayback(spotifyPlaybackToken);
        if ("engine" in connected) return use(connected.engine);
        if (!cancelled) setNote(`${connected.error} Playing 30-second previews.`);
      } else if (!cancelled) setNote(choice.note);
      use(new PreviewPlayback());
    })();
    return () => {
      cancelled = true;
      made?.destroy();
      setEngine(null);
      setStatus("idle");
    };
  }, [active]);

  const trackKey = track?.key ?? null;
  const trackRef = useRef(track);
  useEffect(() => {
    trackRef.current = track;
  });
  const finish = useCallback(() => {
    if (!onEndedRef.current()) setEndedKey(trackRef.current?.key ?? null);
  }, []);
  useEffect(() => engine?.onEnded(finish), [engine, finish]);

  useEffect(() => {
    const current = trackRef.current;
    if (!engine || !current) return;
    let cancelled = false;
    let skip: number | undefined;
    setStatus("loading");
    void engine.play(current).then((reached) => {
      if (cancelled) return;
      setStatus(reached);
      if (reached === "unavailable") skip = window.setTimeout(finish, NO_AUDIO_MS);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(skip);
      // Whatever plays next (a new track, or this one again after a restart) hasn't ended.
      setEndedKey(null);
    };
  }, [engine, trackKey, finish]);

  const nextId = next?.id ?? null;
  useEffect(() => {
    if (engine && next) engine.prefetch(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by id: a new object for the same track needn't fetch again
  }, [engine, nextId]);

  // Ended with nothing queued: the first track queued (a rolling pick, a request, Play next) starts by itself.
  const ended = endedKey != null && endedKey === trackKey;
  useEffect(() => {
    if (ended && nextId) onEndedRef.current();
  }, [ended, nextId]);

  const toggle = useCallback(() => {
    if (!engine || ended) return;
    if (status === "playing") {
      engine.pause();
      setStatus("paused");
    } else if (status === "paused" || status === "needs-click") void engine.resume().then(setStatus);
  }, [engine, status, ended]);

  const stop = useCallback(() => {
    engine?.pause();
    setStatus("paused");
  }, [engine]);

  const shown: ChillStatus = ended ? "ended" : status;
  return { engine, status: shown, note, toggle, stop, analyser: engine?.analyser ?? null };
}

export type ChillPlayback = ReturnType<typeof useChillPlayback>;
