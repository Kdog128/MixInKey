"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Music, Search, X } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { rateLimitWait, waitSeconds } from "@/lib/http/client-retry";
import { SEARCH_DEBOUNCE_MS, searchMemory } from "@/lib/search-cache";
import { FIELD_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** A search result as the guest routes take it (`guestSubmitSchema.track`). */
export interface GuestPick {
  id: string;
  name: string;
  artist: string;
  album: string;
  image: string | null;
  preview_url: string | null;
  duration_ms: number;
  isrc: string | null;
  release_date: string | null;
}

type Result = { id: string; name: string; artist: string; album?: string; image?: string | null; preview_url?: string | null; duration_ms?: number; isrc?: string | null; release_date?: string | null };

/** What the search answered, and for which query: only shown while the field still says that query. */
type Answer = { query: string } & ({ status: "done"; picks: GuestPick[] } | { status: "error" } | { status: "busy"; waitMs: number });

const toPick = (t: Result): GuestPick => ({
  id: t.id,
  name: t.name,
  artist: t.artist,
  album: t.album ?? "",
  image: t.image ?? null,
  preview_url: t.preview_url ?? null,
  duration_ms: t.duration_ms ?? 0,
  isrc: t.isrc ?? null,
  release_date: t.release_date ?? null,
});

/**
 * Search for the guest pages: one big field (the app's own search route,
 * debounced, answered queries remembered — `lib/search-cache.ts`) and results
 * as large tappable rows — built for a thumb on a phone in a dark room, not
 * the DJ's search with its filters. A busy search (429: a whole venue shares
 * one IP) says when to try again. Results show only for the query they
 * answer: while a new one is on its way, or after it failed, the previous
 * query's tracks aren't there to tap.
 */
export function GuestSearch({ onPick, label }: { onPick: (pick: GuestPick) => void; label: string }) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const id = ++latest.current;
    const show = (tracks: Result[]) => setAnswer({ query: q, status: "done", picks: tracks.filter((t) => t.id && t.name && t.artist).map(toPick) });
    const known = searchMemory.exact(q);
    const timer = window.setTimeout(async () => {
      if (known) return show(known as Result[]);
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(q)}`, { cache: "no-store" }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { tracks?: Result[] } | null;
      if (res?.ok && body) searchMemory.remember(q, body.tracks ?? []);
      if (id !== latest.current) return;
      const wait = res ? rateLimitWait(res) : null;
      if (wait != null) return setAnswer({ query: q, status: "busy", waitMs: wait });
      if (!res?.ok || !body) return setAnswer({ query: q, status: "error" });
      show(body.tracks ?? []);
    }, known ? 0 : SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const q = query.trim();
  const short = q.length < 2;
  // The answer for what the field says now, or null while it's on its way.
  const current = !short && answer?.query === q ? answer : null;
  const picks = current?.status === "done" ? current.picks : [];

  return (
    <div className="flex flex-col gap-3">
      <label className="relative block">
        <span className="sr-only">{label}</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Song or artist"
          className={cn(FIELD_CLASS, "h-14 rounded-2xl pl-12 pr-12 text-base [&::-webkit-search-cancel-button]:appearance-none")}
          data-testid="guest-search"
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Clear the search" className="absolute right-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
            <X className="size-5" />
          </button>
        )}
      </label>
      {!short && !current && (
        <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Searching…
        </p>
      )}
      {current?.status === "error" && <p className="px-1 text-sm text-amber-200">Search isn’t answering. Try again in a moment.</p>}
      {current?.status === "busy" && (
        <p className="px-1 text-sm text-amber-200" role="status">
          Lots of searches right now. Try again in {waitSeconds(current.waitMs)}.
        </p>
      )}
      {current?.status === "done" && picks.length === 0 && <p className="px-1 text-sm text-muted-foreground">Nothing found. Try the artist’s name.</p>}
      {picks.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Search results" data-testid="guest-results">
          {picks.map((pick) => (
            <li key={pick.id}>
              <button
                type="button"
                onClick={() => onPick(pick)}
                className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-2.5 text-left transition-colors hover:border-[#a855f7]/50 hover:bg-[#a855f7]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 active:scale-[0.99]"
              >
                {pick.image ? (
                  <Artwork src={pick.image} className="size-12 rounded-xl" />
                ) : (
                  <span className="flex size-12 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-900">
                    <Music className="size-5 text-muted-foreground" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-foreground">{pick.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{pick.artist}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
