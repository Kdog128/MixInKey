"use client";

/**
 * What's Next: tracks that mix out of Track 2, from `/api/recommendations/next-track`.
 *
 * Each pick shows its BPM, key, label, how it mixes from Track 2, a badge for
 * where it came from, a one-line reason it fits, and links to the source
 * tracklist and Beatport when known. The dice re-rolls (excluding what you've
 * seen); an empty result explains why and offers other sources. "Add a DJ set
 * tracklist" feeds the Played-in-sets source.
 * Rendered by `CompatibilityCard`; self-contained so a compact layout can
 * reuse it.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Dices, ExternalLink, ListPlus, Loader2, Music, Sparkles } from "lucide-react";
import { getKeyCompatStyle, parseMusicalKeyString, type CamelotKey, type KeyCompatibility } from "@/lib/camelot";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { visitorFetch } from "@/lib/visitor-id";

interface NextTrackResult {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot: string;
  compatibility: KeyCompatibility;
  reason?: string;
  low_confidence?: boolean;
  source?: string;
  label?: string | null;
  links?: { tracklist?: string; beatport?: string };
}

/** Badge text for each recommendation source. */
const SOURCE_BADGES: Record<string, string> = {
  sets: "Played in sets",
  beatport_chart: "Beatport chart",
  own_playlists: "Your playlists",
  playlists: "Playlists",
  lastfm_track: "Last.fm",
  lastfm_artist: "Last.fm",
  cache: "Your cache",
};

const RECS_LINK_CLASS =
  "inline-flex items-center gap-1 rounded-sm text-[10px] font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

const RECS_ACTION_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-2 text-xs font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

interface NextTrackResponse {
  tracks: NextTrackResult[];
  /** Why there are no tracks; absent on cached and older responses. */
  empty?: { code: string; message: string } | null;
  seed?: { low_confidence: boolean; originals: string[] };
  /** Things the DJ can do for better results, e.g. reconnect Spotify. */
  notes?: string[];
}

interface NextTrackRequest {
  track2: {
    spotify_id: string;
    camelot: string;
    bpm: number;
    name: string;
    artist: string;
    release_date: string | null;
  };
  exclude_spotify_ids?: string[];
  widen?: boolean;
  paired_with?: { spotify_id: string; name?: string; artist?: string };
}

const nextTrackFetchInflight = new Map<string, Promise<NextTrackResponse>>();


async function fetchNextTracksOnce(
  requestKey: string,
  body: NextTrackRequest,
  options?: { bust?: boolean }
): Promise<NextTrackResponse> {
  const bust = options?.bust ?? false;

  if (!bust) {
    const existing = nextTrackFetchInflight.get(requestKey);
    if (existing) return existing;
  }

  const promise = (async () => {
    const url = bust
      ? "/api/recommendations/next-track?bust=1"
      : "/api/recommendations/next-track";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error("Next track request failed");

    const data = (await res.json()) as NextTrackResponse;
    return { ...data, tracks: data.tracks ?? [] };
  })();

  if (bust) return promise;

  nextTrackFetchInflight.set(requestKey, promise);

  try {
    return await promise;
  } finally {
    nextTrackFetchInflight.delete(requestKey);
  }
}


/** Cover art, or a placeholder when there is none or it fails to load. */
function Artwork({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex size-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <Music className="size-5 text-muted-foreground/60" aria-hidden="true" />
      )}
    </div>
  );
}

function NextTrackCard({ track }: { track: NextTrackResult }) {
  const camelotKey = parseMusicalKeyString(track.camelot);
  const camelotStyle = camelotKey ? getKeyCompatStyle("compatible") : null;
  const compatStyle = getKeyCompatStyle(track.compatibility.type);

  return (
    <div className="flex items-start gap-3 rounded-xl border border-border/50 bg-background/30 p-3">
      <Artwork src={track.image} />
      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">{track.name}</p>
          <p className="text-xs text-muted-foreground truncate">{track.artist}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {track.bpm != null && (
            <span
              className="text-[10px] font-mono text-muted-foreground"
              title={track.low_confidence ? "From a DJ-mix edit — BPM and key may be pitched" : undefined}
            >
              {track.low_confidence ? "≈" : ""}
              {track.bpm} BPM
            </span>
          )}
          {camelotKey && camelotStyle && (
            <span
              className="inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold font-mono"
              style={{
                color: camelotStyle.color,
                backgroundColor: camelotStyle.bg,
                borderColor: camelotStyle.border,
              }}
            >
              {track.camelot}
            </span>
          )}
          {track.label && <span className="truncate text-[10px] text-muted-foreground/80">{track.label}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="inline-flex w-fit items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-tight"
            style={{
              color: compatStyle.color,
              backgroundColor: compatStyle.bg,
              borderColor: compatStyle.border,
            }}
          >
            Track 2: {track.compatibility.label}
          </span>
          {track.source && SOURCE_BADGES[track.source] && (
            <span className="inline-flex w-fit items-center rounded-md border border-[#a855f7]/30 bg-[#a855f7]/10 px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-[#c084fc]">
              {SOURCE_BADGES[track.source]}
            </span>
          )}
        </div>
        {track.reason && (
          <p className="text-[11px] leading-snug text-muted-foreground/80">{track.reason}</p>
        )}
        {(track.links?.tracklist || track.links?.beatport) && (
          <div className="flex flex-wrap items-center gap-3">
            {track.links.tracklist && (
              <a href={track.links.tracklist} target="_blank" rel="noopener noreferrer" className={RECS_LINK_CLASS}>
                Tracklist
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            )}
            {track.links.beatport && (
              <a href={track.links.beatport} target="_blank" rel="noopener noreferrer" className={RECS_LINK_CLASS}>
                Beatport
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** "Add a DJ set tracklist": a link or pasted text that feeds the Played-in-sets source. */
function TracklistImport({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fieldId = useId();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const input = value.trim();
    if (!input) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await visitorFetch("/api/recommendations/tracklists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(/^https?:\/\/\S+$/.test(input) ? { url: input } : { text: input }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setStatus({ ok: false, text: data.error ?? "Couldn’t add that tracklist." });
        return;
      }
      setStatus({ ok: true, text: data.message ?? "Tracklist added." });
      setValue("");
      onAdded();
    } catch {
      setStatus({ ok: false, text: "Couldn’t reach MixInKey. Try again." });
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex w-fit items-center gap-1.5 rounded-sm text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          <ListPlus className="size-3.5" aria-hidden="true" />
          Add a DJ set tracklist
        </button>
        {status?.ok && <p className="text-[11px] leading-snug text-[#c084fc]">{status.text}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-xl border border-border/50 bg-background/30 p-3">
      <label htmlFor={fieldId} className="text-[11px] leading-snug text-muted-foreground">
        Paste a 1001Tracklists, YouTube or SoundCloud link, or the tracklist itself (one “Artist - Title” per line).
      </label>
      <textarea
        id={fieldId}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        rows={3}
        placeholder="https://www.1001tracklists.com/tracklist/…"
        className="w-full min-w-0 resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || !value.trim()} className={RECS_ACTION_CLASS}>
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <ListPlus className="size-3.5" aria-hidden="true" />}
          Add tracklist
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setStatus(null);
          }}
          className="rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          Cancel
        </button>
      </div>
      {status && (
        <p className={cn("text-[11px] leading-snug", status.ok ? "text-[#c084fc]" : "text-[#fbbf24]")}>{status.text}</p>
      )}
    </form>
  );
}

export function WhatsNext({
  trackBId,
  trackBName,
  trackBArtist,
  trackBReleaseDate,
  camelotB,
  bpmB,
  pairedWith,
}: {
  trackBId: string;
  trackBName?: string;
  trackBArtist?: string;
  trackBReleaseDate: string | null;
  camelotB: CamelotKey;
  bpmB: number | null;
  /** Track 1 of the comparison: never suggested, nor any song mashed into it. */
  pairedWith?: { spotify_id: string; name?: string; artist?: string };
}) {
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<NextTrackResponse | null>(null);
  /** Every track shown for this seed, so re-rolls bring new ones. */
  const seenRef = useRef(new Set<string>());

  const requestKey = `${trackBId}:${camelotB.label}:${bpmB ?? 0}:${trackBName ?? ""}:${trackBArtist ?? ""}:${pairedWith?.spotify_id ?? ""}`;
  const requestBody: NextTrackRequest = {
    track2: {
      spotify_id: trackBId,
      camelot: camelotB.label,
      bpm: bpmB ?? 0,
      name: trackBName ?? "",
      artist: trackBArtist ?? "",
      release_date: trackBReleaseDate,
    },
    ...(pairedWith ? { paired_with: pairedWith } : {}),
  };

  function show(next: NextTrackResponse | null) {
    setResult(next);
    for (const track of next?.tracks ?? []) seenRef.current.add(track.spotify_id);
  }

  async function reload() {
    setLoading(true);
    try {
      show(await fetchNextTracksOnce(requestKey, requestBody, { bust: true }));
    } catch {
      show(null);
    } finally {
      setLoading(false);
    }
  }

  async function handleReroll() {
    setLoading(true);
    try {
      const exclude = [...seenRef.current];
      let next = await fetchNextTracksOnce(
        requestKey,
        { ...requestBody, widen: true, exclude_spotify_ids: exclude },
        { bust: true }
      );
      if (next.tracks.length === 0 && exclude.length > 0) {
        // Every verified pick has been shown: start the cycle again.
        seenRef.current.clear();
        next = await fetchNextTracksOnce(requestKey, { ...requestBody, widen: true }, { bust: true });
      }
      show(next);
    } catch {
      show(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    seenRef.current = new Set();

    async function loadInitialNextTracks() {
      setLoading(true);
      try {
        const results = await fetchNextTracksOnce(requestKey, requestBody);
        if (cancelled) return;
        show(results);
      } catch {
        if (!cancelled) show(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitialNextTracks();
    return () => {
      cancelled = true;
    };
  }, [trackBId, camelotB.label, bpmB, trackBName, trackBArtist, pairedWith?.spotify_id]);

  const tracks = result?.tracks ?? [];
  const emptyMessage = result
    ? result.empty?.message ?? "No compatible tracks found yet."
    : "Couldn’t load suggestions. Check your connection and try again.";
  const segmentOriginals = result?.seed?.originals ?? [];

  return (
    <div className={cn(COHESIVE_INNER_CARD_CLASS, "px-4 py-3 flex flex-col gap-3")} style={cohesiveSurfaceStyle()}>
      <div className="flex items-start gap-2.5">
        <Sparkles className="size-5 text-[#a855f7] flex-shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-wide text-foreground">What&apos;s Next</h3>
            <span className="group/next-reroll relative ml-auto inline-flex">
              <button
                type="button"
                onClick={handleReroll}
                disabled={loading}
                aria-label="Get different suggestions"
                className="inline-flex rounded-md p-1.5 text-muted-foreground transition-[color,filter] hover:text-white hover:drop-shadow-[0_0_8px_rgba(168,85,247,0.85)] disabled:pointer-events-none disabled:opacity-40 disabled:grayscale focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
              >
                <Dices className="size-5" aria-hidden="true" />
              </button>
              <span
                role="tooltip"
                className="pointer-events-none absolute top-[calc(100%+6px)] right-0 z-50 w-max rounded-md border border-border bg-popover px-2.5 py-1.5 text-[11px] text-popover-foreground shadow-lg opacity-0 invisible transition-opacity duration-150 group-hover/next-reroll:visible group-hover/next-reroll:opacity-100"
              >
                Get different suggestions
              </span>
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground/80 mt-0.5 leading-snug">
            Tracks that flow well after Track 2
          </p>
          {!loading && result?.seed?.low_confidence && (
            <p className="text-[11px] mt-1 font-medium leading-snug text-[#fbbf24]">
              DJ-mix segment — matched on{" "}
              {segmentOriginals.length > 0 ? segmentOriginals.join(" + ") : "the original songs"}. BPM and
              key may be pitched.
            </p>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-[#a855f7]" />
          Finding next tracks…
        </div>
      ) : tracks.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-2 py-4 text-center">
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">{emptyMessage}</p>
          <button type="button" onClick={handleReroll} className={RECS_ACTION_CLASS}>
            <Dices className="size-3.5" aria-hidden="true" />
            {result ? "Try other sources" : "Try again"}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {tracks.map((track) => (
            <NextTrackCard key={track.spotify_id} track={track} />
          ))}
        </div>
      )}
      <TracklistImport onAdded={() => void reload()} />
      {!loading &&
        result?.notes?.map((note) => (
          <p key={note} className="text-[11px] leading-snug text-muted-foreground/70">
            {note}
          </p>
        ))}
    </div>
  );
}
