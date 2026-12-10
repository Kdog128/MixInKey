"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { isFullScreenPath } from "@/lib/full-screen-routes";
import { cn } from "@/lib/utils";
import { useDocumentVisible } from "@/lib/use-document-visible";
import { useVisualizerRunning } from "@/lib/visualizer/use-running";

interface ArtworkMosaicWallProps {
  active?: boolean;
  className?: string;
}

/** Upper bound so very tall or very wide windows don't request hundreds of covers. */
const MAX_TILES = 168;
const IMAGE_OPACITY = 0.22;
const CROSSFADE_MS = 1000;
const ARTWORK_FETCH_LIMIT = 500;
/** Rendered tile width per breakpoint (grid cols below), for srcset selection. */
const TILE_SIZES = "(min-width: 1024px) 9vw, (min-width: 768px) 10vw, (min-width: 640px) 13vw, 17vw";

/** Covers that failed to load this session; never assigned again. */
const brokenArtworkUrls = new Set<string>();

/**
 * Spotify CDN covers come in 64/300/640 px variants under the same hash; the
 * cache stores the 300 px one. Offer the 640 px one too so retina and wide
 * screens get a sharp tile, and let the browser pick by tile size.
 */
function artworkSrcSet(url: string): string | undefined {
  const match = url.match(/^(https:\/\/i\.scdn\.co\/image\/ab67616d0000)(1e02|b273|4851)([0-9a-f]+)$/);
  if (!match) return undefined;
  const [, prefix, , hash] = match;
  return `${prefix}1e02${hash} 300w, ${prefix}b273${hash} 640w`;
}

function dedupeArtworkUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of urls) {
    const url = raw?.trim();
    if (!url || seen.has(url) || brokenArtworkUrls.has(url)) continue;
    seen.add(url);
    unique.push(url);
  }
  return unique;
}

/** Persist artwork URLs across client navigations so the mosaic does not refetch/reset. */
let cachedArtworkUrls: string[] | null = null;
let artworkFetchPromise: Promise<string[]> | null = null;

async function fetchArtworkUrls(): Promise<string[]> {
  if (cachedArtworkUrls) return cachedArtworkUrls;
  if (artworkFetchPromise) return artworkFetchPromise;

  artworkFetchPromise = (async () => {
    try {
      const res = await fetch(`/api/tracks/artwork-wall?limit=${ARTWORK_FETCH_LIMIT}`);
      const data = (await res.json()) as {
        artwork_urls?: string[];
        unique_count?: number;
        count?: number;
      };
      if (res.ok && Array.isArray(data.artwork_urls) && data.artwork_urls.length > 0) {
        cachedArtworkUrls = dedupeArtworkUrls(data.artwork_urls);
        return cachedArtworkUrls;
      }
    } catch (err) {
      console.warn("[mosaic] Artwork fetch failed:", err);
    }
    // Leave the cache empty so the next navigation retries instead of
    // pinning a blank wall for the whole session.
    artworkFetchPromise = null;
    return [];
  })();

  return artworkFetchPromise;
}

function shuffleArray<T>(array: T[]): T[] {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getGridCols(width: number): number {
  if (width >= 1024) return 12;
  if (width >= 768) return 10;
  if (width >= 640) return 8;
  return 6;
}

/** Sidebar rail (4rem) is outside the wall from md up; p-3 + gap-2 match the grid classes. */
function computeTileCount(width: number, height: number): number {
  const cols = getGridCols(width);
  const wallWidth = width >= 768 ? width - 64 : width;
  const tile = (wallWidth - 24 - 8 * (cols - 1)) / cols;
  const rows = Math.ceil((height - 24 + 8) / (tile + 8)) + 1;
  return Math.min(MAX_TILES, Math.max(cols, cols * rows));
}

function useMosaicGridDims(): { cols: number; tileCount: number } {
  const [dims, setDims] = useState({ cols: 6, tileCount: 72 });

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const cols = getGridCols(window.innerWidth);
        const tileCount = computeTileCount(window.innerWidth, window.innerHeight);
        setDims((prev) => (prev.cols === cols && prev.tileCount === tileCount ? prev : { cols, tileCount }));
      });
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
    };
  }, []);

  return dims;
}

function pickUrlAvoiding(
  pool: string[],
  forbidden: Set<string>,
  exclude?: string
): string {
  if (pool.length === 0) return "";

  const live = pool.filter((url) => !brokenArtworkUrls.has(url));
  if (live.length === 0) return "";
  pool = live;

  const blocked = new Set(forbidden);
  if (exclude) blocked.add(exclude);

  const unused = pool.filter((url) => !blocked.has(url));
  if (unused.length > 0) {
    return unused[Math.floor(Math.random() * unused.length)];
  }

  // Pool smaller than the wall: never repeat the tile's current cover if possible.
  if (exclude && pool.length > 1) {
    const withoutExclude = pool.filter((url) => url !== exclude);
    if (withoutExclude.length > 0) {
      return withoutExclude[Math.floor(Math.random() * withoutExclude.length)];
    }
  }

  return pool[Math.floor(Math.random() * pool.length)];
}

/** Build tile assignments: use all unique URLs first when possible, else expand then Fisher-Yates shuffle. */
function expandAndShuffleAssignments(uniqueUrls: string[], tileCount: number): string[] {
  if (uniqueUrls.length === 0) return [];

  if (uniqueUrls.length >= tileCount) {
    return shuffleArray([...uniqueUrls]).slice(0, tileCount);
  }

  const expanded: string[] = [];
  while (expanded.length < tileCount) {
    expanded.push(...uniqueUrls);
  }

  return shuffleArray(expanded.slice(0, tileCount));
}

function buildInitialPairs(
  assignments: string[],
  pool: string[]
): { urlA: string; urlB: string }[] {
  const usedOnScreen = new Set(assignments);
  return assignments.map((urlA) => {
    const urlB = pickUrlAvoiding(pool, usedOnScreen, urlA);
    return { urlA, urlB };
  });
}

interface MosaicGridContextValue {
  cols: number;
  shuffledUrls: string[];
  pickCycleUrl: (tileIndex: number, exclude?: string) => string;
  setVisibleUrl: (tileIndex: number, url: string) => void;
}

const MosaicGridContext = createContext<MosaicGridContextValue | null>(null);

function useMosaicGrid(): MosaicGridContextValue {
  const context = useContext(MosaicGridContext);
  if (!context) {
    throw new Error("CyclingTile must be used within ArtworkMosaicWall");
  }
  return context;
}

function MosaicGridProvider({
  shuffledUrls,
  cols,
  initialPairs,
  children,
}: {
  shuffledUrls: string[];
  cols: number;
  initialPairs: { urlA: string; urlB: string }[];
  children: React.ReactNode;
}) {
  const visibleUrlsRef = useRef<Map<number, string>>(new Map());
  const reservedUrlsRef = useRef<Map<number, string>>(new Map());
  const fadingOutUntilRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const next = new Map<number, string>();
    initialPairs.forEach((pair, tileIndex) => {
      next.set(tileIndex, pair.urlA);
    });
    visibleUrlsRef.current = next;
    reservedUrlsRef.current = new Map();
    fadingOutUntilRef.current = new Map();
  }, [initialPairs]);

  const getUsedOnScreen = useCallback((tileIndex: number): Set<string> => {
    const used = new Set<string>();
    const now = Date.now();

    for (const [index, url] of visibleUrlsRef.current) {
      if (index !== tileIndex && url) used.add(url);
    }
    for (const [index, url] of reservedUrlsRef.current) {
      if (index !== tileIndex && url) used.add(url);
    }
    for (const [url, until] of fadingOutUntilRef.current) {
      if (until > now) used.add(url);
      else fadingOutUntilRef.current.delete(url);
    }
    return used;
  }, []);

  const pickCycleUrl = useCallback(
    (tileIndex: number, exclude?: string): string => {
      const next = pickUrlAvoiding(shuffledUrls, getUsedOnScreen(tileIndex), exclude);
      reservedUrlsRef.current.set(tileIndex, next);
      return next;
    },
    [shuffledUrls, getUsedOnScreen]
  );

  const setVisibleUrl = useCallback((tileIndex: number, url: string) => {
    const previous = visibleUrlsRef.current.get(tileIndex);
    visibleUrlsRef.current.set(tileIndex, url);
    if (reservedUrlsRef.current.get(tileIndex) === url) {
      reservedUrlsRef.current.delete(tileIndex);
    }
    if (previous && previous !== url) {
      fadingOutUntilRef.current.set(previous, Date.now() + CROSSFADE_MS);
    }
  }, []);

  const value = useMemo(
    () => ({ cols, shuffledUrls, pickCycleUrl, setVisibleUrl }),
    [cols, shuffledUrls, pickCycleUrl, setVisibleUrl]
  );

  return <MosaicGridContext.Provider value={value}>{children}</MosaicGridContext.Provider>;
}

function CyclingTile({
  tileIndex,
  initialUrlA,
  initialUrlB,
  canCycle,
}: {
  tileIndex: number;
  initialUrlA: string;
  initialUrlB: string;
  canCycle: boolean;
}) {
  const { pickCycleUrl, setVisibleUrl } = useMosaicGrid();
  const [urlA, setUrlA] = useState(initialUrlA);
  const [urlB, setUrlB] = useState(initialUrlB);
  const [showB, setShowB] = useState(false);
  const [loadedA, setLoadedA] = useState(false);
  const [loadedB, setLoadedB] = useState(false);
  /** Layer waiting to fade in once its image has decoded. */
  const pendingRef = useRef<"A" | "B" | null>(null);
  const loadedARef = useRef(false);
  const loadedBRef = useRef(false);

  const showBRef = useRef(showB);
  const urlARef = useRef(urlA);
  const urlBRef = useRef(urlB);

  // No reset effect on new initial URLs: the wall re-keys tiles when the
  // layout changes, so each tile mounts fresh. (A reset effect here used to
  // clear `loaded` after a cached cover had already fired onLoad, leaving the
  // tile blank until its first cycle.)

  useEffect(() => {
    showBRef.current = showB;
  }, [showB]);

  useEffect(() => {
    urlARef.current = urlA;
  }, [urlA]);

  useEffect(() => {
    urlBRef.current = urlB;
  }, [urlB]);

  useEffect(() => {
    setVisibleUrl(tileIndex, showB ? urlB : urlA);
  }, [tileIndex, showB, urlA, urlB, setVisibleUrl]);

  const handleLoad = (layer: "A" | "B") => {
    if (layer === "A") {
      loadedARef.current = true;
      setLoadedA(true);
    } else {
      loadedBRef.current = true;
      setLoadedB(true);
    }
    if (pendingRef.current === layer) {
      pendingRef.current = null;
      setShowB(layer === "B");
    }
  };

  /** Queue a layer to fade in; flips now if it already holds a decoded cover. */
  const reveal = (layer: "A" | "B", sourceChanged: boolean) => {
    const ready = layer === "A" ? loadedARef.current : loadedBRef.current;
    if (!sourceChanged && ready) {
      pendingRef.current = null;
      setShowB(layer === "B");
    } else {
      pendingRef.current = layer;
    }
  };

  const handleError = (layer: "A" | "B", failedUrl: string) => {
    brokenArtworkUrls.add(failedUrl);
    const replacement = pickCycleUrl(tileIndex, failedUrl);
    if (!replacement || replacement === failedUrl || brokenArtworkUrls.has(replacement)) return;
    if (layer === "A") setUrlA(replacement);
    else setUrlB(replacement);
  };

  useEffect(() => {
    if (!canCycle) return;

    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout>;

    const scheduleCycle = () => {
      const delay = 8000 + Math.random() * 4000;
      timeoutId = setTimeout(() => {
        if (cancelled) return;

        // Swap the hidden layer's source; it fades in from onLoad, so a slow
        // or dead cover never replaces a visible one with a blank square.
        if (showBRef.current) {
          const next = pickCycleUrl(tileIndex, urlBRef.current);
          const changed = Boolean(next) && next !== urlARef.current;
          if (changed) {
            loadedARef.current = false;
            setLoadedA(false);
            setUrlA(next);
          }
          reveal("A", changed);
        } else {
          const next = pickCycleUrl(tileIndex, urlARef.current);
          const changed = Boolean(next) && next !== urlBRef.current;
          if (changed) {
            loadedBRef.current = false;
            setLoadedB(false);
            setUrlB(next);
          }
          reveal("B", changed);
        }

        scheduleCycle();
      }, delay);
    };

    const initialDelay = 500 + ((tileIndex * 347) % 2200);
    timeoutId = setTimeout(scheduleCycle, initialDelay);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [tileIndex, pickCycleUrl, canCycle]);

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-sm">
      {urlA ? (
        <img
          src={urlA}
          srcSet={artworkSrcSet(urlA)}
          sizes={TILE_SIZES}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && !loadedARef.current) handleLoad("A");
          }}
          onLoad={() => handleLoad("A")}
          onError={() => handleError("A", urlA)}
          className="absolute inset-0 size-full object-cover transition-opacity ease-in-out"
          style={{
            opacity: loadedA && !showB ? IMAGE_OPACITY : 0,
            transitionDuration: `${CROSSFADE_MS}ms`,
          }}
        />
      ) : null}
      {urlB ? (
        <img
          src={urlB}
          srcSet={artworkSrcSet(urlB)}
          sizes={TILE_SIZES}
          alt=""
          decoding="async"
          loading="lazy"
          referrerPolicy="no-referrer"
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && !loadedBRef.current) handleLoad("B");
          }}
          onLoad={() => handleLoad("B")}
          onError={() => handleError("B", urlB)}
          className="absolute inset-0 size-full object-cover transition-opacity ease-in-out"
          style={{
            opacity: loadedB && showB ? IMAGE_OPACITY : 0,
            transitionDuration: `${CROSSFADE_MS}ms`,
          }}
        />
      ) : null}
    </div>
  );
}

export function ArtworkMosaicWall({ active: wanted = true, className }: ArtworkMosaicWallProps) {
  // Full-screen guest and crowd pages cover the wall: don't download covers nobody sees.
  const fullScreen = isFullScreenPath(usePathname() ?? "");
  const active = wanted && !fullScreen;
  const [artworkUrls, setArtworkUrls] = useState<string[]>(() => cachedArtworkUrls ?? []);
  const { cols, tileCount } = useMosaicGridDims();
  const documentVisible = useDocumentVisible();
  // A running visualizer gets the GPU: the covers hold still behind it.
  const visualizerRunning = useVisualizerRunning();

  useEffect(() => {
    if (!active) return;

    let cancelled = false;

    void fetchArtworkUrls().then((urls) => {
      if (!cancelled) setArtworkUrls(dedupeArtworkUrls(urls));
    });

    return () => {
      cancelled = true;
    };
  }, [active]);

  const gridLayout = useMemo(() => {
    const uniqueUrls = dedupeArtworkUrls(artworkUrls);
    if (uniqueUrls.length === 0) return null;

    const assignments = expandAndShuffleAssignments(uniqueUrls, tileCount);
    const initialPairs = buildInitialPairs(assignments, uniqueUrls);


    return { uniqueUrls, initialPairs, layoutKey: `${tileCount}:${assignments.join("|")}` };
  }, [artworkUrls, tileCount]);

  if (!active) return null;

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-y-0 left-0 right-0 md:left-16 z-0 overflow-hidden isolate",
        className
      )}
      style={{ contain: "strict" }}
      aria-hidden="true"
    >
      {gridLayout ? (
        <MosaicGridProvider
          shuffledUrls={gridLayout.uniqueUrls}
          cols={cols}
          initialPairs={gridLayout.initialPairs}
        >
          <div className="absolute inset-0 grid auto-rows-min grid-cols-6 content-start gap-2 p-3 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12">
            {gridLayout.initialPairs.map((pair, tileIndex) => (
              <CyclingTile
                key={`${gridLayout.layoutKey}-${tileIndex}`}
                tileIndex={tileIndex}
                initialUrlA={pair.urlA}
                initialUrlB={pair.urlB}
                canCycle={gridLayout.uniqueUrls.length > 1 && documentVisible && !visualizerRunning}
              />
            ))}
          </div>
        </MosaicGridProvider>
      ) : null}

      <div className="absolute inset-0 bg-gradient-to-b from-transparent from-0% via-background/10 via-75% to-background/90 to-100%" />
    </div>
  );
}
