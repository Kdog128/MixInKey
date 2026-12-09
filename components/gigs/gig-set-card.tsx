"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Link2, ListMusic, Loader2, Unlink } from "lucide-react";
import type { Gig, GigSet, UpdateGigInput } from "@/lib/gigs/model";
import { performHref } from "@/lib/perform-pick";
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
          {gig.sets.map((set) => (
            <LinkedSet key={set.id} gigId={gig.id} set={set} busy={busy} onUnlink={() => run({ unlink_set_id: set.id })} />
          ))}
        </ul>
      ) : (
        <LinkSetForm busy={busy} onLink={(id) => run({ link_set_id: id })} />
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </section>
  );
}

function LinkedSet({ gigId, set, busy, onUnlink }: { gigId: string; set: GigSet; busy: boolean; onUnlink: () => void }) {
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
        <Link href={performHref({ kind: "gig", id: gigId })} className={ACCENT_BUTTON_CLASS}>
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
  const [sets, setSets] = useState<SavedSet[] | null>(null);
  const [selected, setSelected] = useState("");

  useEffect(() => {
    visitorFetch("/api/setlists")
      .then((res) => (res.ok ? res.json() : { setlists: [] }))
      .then((data: { setlists?: SavedSet[] }) => {
        setSets(data.setlists ?? []);
        setSelected(data.setlists?.[0]?.id ?? "");
      })
      .catch(() => setSets([]));
  }, []);

  if (sets == null) {
    return <Loader2 className="mx-auto my-3 size-5 animate-spin text-muted-foreground" aria-label="Loading saved sets" />;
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
