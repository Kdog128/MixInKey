"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, Plus } from "lucide-react";
import { GigFeedCard } from "@/components/gig-feed/gig-feed-card";
import { GigCard } from "@/components/gigs/gig-card";
import { GigsUnavailable } from "@/components/gigs/gigs-unavailable";
import { GradientFlowIcon } from "@/components/gradient-flow-icon";
import { PageHeader } from "@/components/page-header";
import { createGig, fetchGigs, GigsApiError, isGigsUnavailable } from "@/lib/gigs/client";
import { localIsoDate, splitGigsByDate, type Gig } from "@/lib/gigs/model";
import {
  ACCENT_BUTTON_CLASS,
  EYEBROW_CLASS,
  FIELD_CLASS,
  PAGE_CONTENT_CLASS,
  PAGE_SECTION_CARD_CLASS,
  cohesiveCardStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export default function GigsPage() {
  const [gigs, setGigs] = useState<Gig[] | null>(null);
  const [unavailable, setUnavailable] = useState<GigsApiError | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Gigs | MixInKey";
    fetchGigs()
      .then(setGigs)
      .catch((err: unknown) => {
        if (isGigsUnavailable(err)) setUnavailable(err);
        else setLoadError(err instanceof Error ? err.message : "Couldn't load your gigs");
        setGigs([]);
      });
  }, []);

  const { upcoming, past } = splitGigsByDate(gigs ?? [], localIsoDate());

  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "gap-4")}>
        <PageHeader
          icon="shovel"
          title="Gigs"
          description="Every set starts with a gig. Name the night, brief it, and link the set you'll play."
        />
        <Link href="/gigs/venues" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-[#c084fc]">
          <MapPin className="size-3.5" />
          Venues
        </Link>

        {unavailable ? (
          <GigsUnavailable error={unavailable} />
        ) : (
          <>
            <NewGigForm />

            <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-5")} style={cohesiveCardStyle()}>
              {gigs == null ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading gigs" />
                </div>
              ) : loadError ? (
                <p className="py-6 text-center text-sm text-red-400">{loadError}</p>
              ) : gigs.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <GradientFlowIcon name="shovel" className="size-8 opacity-50" />
                  <p className="text-sm text-muted-foreground">No gigs yet. Name your next one above to start digging.</p>
                </div>
              ) : (
                <>
                  <GigGroup title="Upcoming" gigs={upcoming} />
                  <GigGroup title="Past" gigs={past} />
                </>
              )}
            </section>

            <GigFeedCard />
          </>
        )}
      </div>
    </main>
  );
}

function GigGroup({ title, gigs }: { title: string; gigs: Gig[] }) {
  if (gigs.length === 0) return null;
  const id = `gigs-${title.toLowerCase()}`;
  return (
    <div className="flex flex-col gap-2">
      <h2 id={id} className={EYEBROW_CLASS}>
        {title}
      </h2>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {gigs.map((gig) => (
          <li key={gig.id}>
            <GigCard gig={gig} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewGigForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Give the gig a name");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const gig = await createGig({ name: name.trim(), gig_date: date || null });
      router.push(`/gigs/${gig.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the gig");
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")}
      style={cohesiveCardStyle()}
      aria-labelledby="new-gig-title"
    >
      <h2 id="new-gig-title" className="text-sm font-semibold tracking-wide text-foreground">
        New gig
      </h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">Name</span>
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="e.g. Blue Light Friday"
            maxLength={200}
            disabled={saving}
            className={FIELD_CLASS}
          />
        </label>
        <label className="flex flex-col gap-1.5 sm:w-44">
          <span className="text-xs text-muted-foreground">Date (optional)</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={saving} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </label>
        <button type="submit" disabled={saving} className={cn(ACCENT_BUTTON_CLASS, "sm:w-auto")}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Create gig
        </button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </form>
  );
}
