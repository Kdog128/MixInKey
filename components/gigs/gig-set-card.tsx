"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Link2, ListMusic, Loader2, Unlink } from "lucide-react";
import type { Gig, GigSet, UpdateGigInput } from "@/lib/gigs/model";
import { performHref, type PerformPick } from "@/lib/perform-pick";
import { visitorFetch } from "@/lib/visitor-id";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  FIELD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const trackCount = (n: number) => `${n} ${n === 1 ? "track" : "tracks"}`;
const savedOn = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** The gig's set: perform or unlink it, or link one of the visitor's saved sets. */
export function GigSetCard({ gig, onChange }: { gig: Gig; onChange: (patch: UpdateGigInput) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(patch: UpdateGigInput) {
    setBusy(true);
    setError(null);
    try {
      await onChange(patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the set");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="gig-set-title">
      <div className="flex items-center gap-2.5">
        <ListMusic className="size-5 flex-shrink-0 text-[#a855f7]" />
        <h2 id="gig-set-title" className="text-sm font-semibold tracking-wide text-foreground">
          Set
        </h2>
      </div>

      {gig.sets.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {gig.sets.map((set, i) => (
            <LinkedSet
              key={set.id}
              // Perform opens a gig's first set; any other row opens its own.
              pick={i === 0 ? { kind: "gig", id: gig.id } : { kind: "set", id: set.id }}
              set={set}
              busy={busy}
              onUnlink={() => run({ unlink_set_id: set.id })}
            />
          ))}
        </ul>
      ) : (
        <LinkSetForm busy={busy} onLink={(id) => run({ link_set_id: id })} />
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </section>
  );
}

function LinkedSet({ pick, set, busy, onUnlink }: { pick: PerformPick; set: GigSet; busy: boolean; onUnlink: () => void }) {
  return (
    <li
      className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center")}
      style={cohesiveSurfaceStyle()}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{set.name}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {trackCount(set.track_count)} · saved {savedOn(set.created_at)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onUnlink} disabled={busy} className={SECONDARY_BUTTON_CLASS} style={cohesiveSurfaceStyle()}>
          <Unlink className="size-4" />
          Unlink
        </button>
        <Link href={performHref(pick)} className={ACCENT_BUTTON_CLASS}>
          Perform this set
          <ArrowRight className="size-4" />
        </Link>
      </div>
    </li>
  );
}

interface SavedSet {
  id: string;
  name: string;
  track_count: number;
}

function LinkSetForm({ busy, onLink }: { busy: boolean; onLink: (id: string) => void }) {
  /** null while loading; "failed" when the list couldn't be read, which isn't the same as having none. */
  const [sets, setSets] = useState<SavedSet[] | "failed" | null>(null);
  const [selected, setSelected] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    visitorFetch("/api/setlists")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ setlists?: SavedSet[] }>;
      })
      .then((data) => {
        if (!live) return;
        setSets(data.setlists ?? []);
        setSelected(data.setlists?.[0]?.id ?? "");
      })
      .catch(() => live && setSets("failed"));
    return () => {
      live = false;
    };
  }, [attempt]);

  if (sets == null) {
    return <Loader2 className="mx-auto my-3 size-5 animate-spin text-muted-foreground" aria-label="Loading saved sets" />;
  }

  if (sets === "failed") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
        <span className="text-red-400">Couldn&apos;t load your saved sets.</span>
        <button
          type="button"
          onClick={() => {
            setSets(null);
            setAttempt((n) => n + 1);
          }}
          className="font-medium text-[#c084fc] hover:underline"
        >
          Try again
        </button>
      </div>
    );
  }

  if (sets.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No saved sets yet. Build one in the{" "}
        <Link href="/setlist" className="font-medium text-[#c084fc] hover:underline">
          Set Planner
        </Link>
        , save it, then link it here.
      </p>
    );
  }

  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (selected) onLink(selected);
      }}
    >
      <label className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">Saved set</span>
        <select value={selected} onChange={(e) => setSelected(e.target.value)} disabled={busy} className={FIELD_CLASS}>
          {sets.map((set) => (
            <option key={set.id} value={set.id}>
              {set.name} · {trackCount(set.track_count)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={busy || !selected} className={ACCENT_BUTTON_CLASS}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
        Link set
      </button>
    </form>
  );
}
