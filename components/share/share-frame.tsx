"use client";

import Link from "next/link";
import { Link2Off, Loader2 } from "lucide-react";
import { PublicShell } from "@/components/guest/public-shell";
import type { ShareLoad } from "@/components/share/use-share-view";
import { cn } from "@/lib/utils";

/**
 * The frame of a shared page (`/t/<token>`, `/s/<token>`): the public shell
 * at reading width, the loading and "this link doesn't work" states, and a
 * quiet footer naming the app. Read-only: nothing here edits anything.
 */
export function ShareFrame<K extends "tracklist" | "pool">({
  load,
  loading,
  children,
}: {
  load: ShareLoad<K>;
  loading: string;
  children: (view: Extract<ShareLoad<K>, { status: "ready" }>["view"]) => React.ReactNode;
}) {
  return (
    <PublicShell wide>
      {load.status === "loading" && (
        <p className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> {loading}
        </p>
      )}
      {(load.status === "gone" || load.status === "error") && (
        <section className="flex flex-1 flex-col items-center justify-center gap-3 text-center" data-testid="share-gone" role="alert">
          <Link2Off className="size-10 text-foreground/40" />
          <p className="text-lg font-semibold">{load.message}</p>
          <p className="max-w-xs text-sm text-muted-foreground">{load.status === "gone" ? "Ask the DJ for a fresh link." : "Your connection or the site had a hiccup."}</p>
        </section>
      )}
      {load.status === "ready" && children(load.view)}
      <footer className="mt-auto flex items-center justify-center gap-1.5 pt-4 text-xs text-muted-foreground">
        Shared from
        <Link href="/" className="gradient-flow-text rounded font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50">
          MixInKey
        </Link>
      </footer>
    </PublicShell>
  );
}

/** "124 BPM" and "8A · Am", or what's known of them. */
export function TrackFacts({ bpm, camelot, musicalKey, className }: { bpm: number | null; camelot: string | null; musicalKey: string | null; className?: string }) {
  const chip = "rounded-md border border-border bg-white/[0.03] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-foreground/80";
  return (
    <span className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <span className={chip}>{bpm ? `${Math.round(bpm)} BPM` : "— BPM"}</span>
      <span className={chip}>{camelot ? [camelot, musicalKey].filter(Boolean).join(" · ") : "Key —"}</span>
    </span>
  );
}
