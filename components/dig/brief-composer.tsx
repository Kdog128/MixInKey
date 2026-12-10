"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";
import { BriefSettingsFields } from "@/components/dig/brief-settings";
import { Chip } from "@/components/dig/chip";
import { ResearchPaused } from "@/components/dig/research-paused";
import { useDigStatus } from "@/components/dig/use-dig-status";
import { useStartDig } from "@/components/dig/use-start-dig";
import { WantedTracks, type WantedPick } from "@/components/dig/wanted-tracks";
import { PopularitySlider } from "@/components/popularity-slider";
import { EXAMPLE_BRIEFS, autoTitle, settingsSummary, type BriefSettings } from "@/lib/dig/brief";
import { fetchTaste } from "@/lib/dig/client";
import { ACCENT_BUTTON_CLASS, EYEBROW_CLASS, FIELD_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const MIN_BRIEF = 5;
const PLACEHOLDER = "Describe the gig in plain English: the room, the crowd, the vibe, tracks you already know you want…";

/** Settings minus what has its own control above the fold (popularity, wanted tracks). */
const optionalSummary = (settings: BriefSettings) => settingsSummary({ ...settings, popularity: undefined, wanted: undefined });

/**
 * "Describe the night": Krate's brief composer plus MixInKey's popularity
 * slider and "tracks I already want", the gig's name, date and venue, and
 * three example briefs. "Build the 50" creates the gig and starts research.
 */
export function BriefComposer() {
  const status = useDigStatus();
  const { start, pending, error } = useStartDig();
  const [brief, setBrief] = useState("");
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [venue, setVenue] = useState("");
  const [settings, setSettings] = useState<BriefSettings>({});
  const [wanted, setWanted] = useState<WantedPick[]>([]);
  const [example, setExample] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [tasteAnswered, setTasteAnswered] = useState<number | null>(null);
  const settingsId = useId();

  useEffect(() => {
    fetchTaste()
      .then((taste) => setTasteAnswered(Object.keys(taste.answers).length))
      .catch(() => undefined);
  }, []);

  const patch = (next: Partial<BriefSettings>) => {
    setSettings((current) => {
      const merged = { ...current, ...next };
      for (const key of Object.keys(next) as (keyof BriefSettings)[]) if (merged[key] === undefined) delete merged[key];
      return merged;
    });
  };

  function applyExample(id: string) {
    const picked = EXAMPLE_BRIEFS.find((e) => e.id === id);
    if (!picked) return;
    setExample(id);
    setBrief(picked.brief);
    setSettings({ ...picked.settings });
  }

  const ready = brief.trim().length >= MIN_BRIEF && !pending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    const brief_settings: BriefSettings = {
      ...settings,
      ...(wanted.length > 0 && { wanted: wanted.map(({ spotify_id, title, artist }) => ({ spotify_id, title, artist })) }),
    };
    void start({
      name: name.trim() || autoTitle(brief, settings.theme),
      brief: brief.trim(),
      brief_settings,
      gig_date: date || null,
      ...(venue.trim() && { venue_notes: venue.trim() }),
    });
  }

  return (
    <form onSubmit={handleSubmit} aria-label="Describe the night" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-6")} style={cohesiveCardStyle()}>
      <div className="flex flex-col gap-2">
        <label htmlFor="dig-brief" className={EYEBROW_CLASS}>
          The brief
        </label>
        <textarea
          id="dig-brief"
          value={brief}
          onChange={(e) => {
            setBrief(e.target.value);
            setExample(null);
          }}
          placeholder={PLACEHOLDER}
          maxLength={4000}
          rows={5}
          className={cn(FIELD_CLASS, "min-h-36 resize-y px-4 py-3 text-base leading-relaxed md:text-lg")}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-muted-foreground">Try an example:</span>
          {EXAMPLE_BRIEFS.map((e) => (
            <Chip key={e.id} pressed={example === e.id} onClick={() => applyExample(e.id)}>
              {e.label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem] md:grid-cols-[minmax(0,1fr)_11rem_minmax(0,1fr)]">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">Gig name (optional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder={brief.trim() ? autoTitle(brief, settings.theme) : "Named from the brief"} className={FIELD_CLASS} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">Date (optional)</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cn(FIELD_CLASS, "[color-scheme:dark]")} />
        </label>
        <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2 md:col-span-1">
          <span className="text-xs text-muted-foreground">Venue (optional)</span>
          <input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={2000} placeholder="Room, sound system, curfew…" className={FIELD_CLASS} />
        </label>
      </div>

      <WantedTracks tracks={wanted} onChange={setWanted} />

      <PopularitySlider value={settings.popularity ?? null} onChange={(popularity) => patch({ popularity: popularity ?? undefined })} />

      <div className="flex flex-col gap-5 border-t border-border/60 pt-5">
        <button
          type="button"
          aria-expanded={settingsOpen}
          aria-controls={settingsId}
          onClick={() => setSettingsOpen((open) => !open)}
          className="group -my-0.5 flex items-center justify-between gap-3 rounded-lg py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground group-hover:text-[#c084fc]">
            <ChevronDown className={cn("size-4 transition-transform", settingsOpen && "rotate-180")} aria-hidden="true" />
            Optional settings
          </span>
          <span className="truncate font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{optionalSummary(settings)}</span>
        </button>
        <div id={settingsId} hidden={!settingsOpen}>
          <BriefSettingsFields settings={settings} onChange={patch} />
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-border/60 pt-5">
        {status && <ResearchPaused status={status} />}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <button type="submit" disabled={!ready} className={cn(ACCENT_BUTTON_CLASS, "flex-shrink-0 whitespace-nowrap px-5 py-3 text-base")}>
            {pending ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
            {pending ? "Starting research…" : status?.paused ? "Save the gig" : "Build the 50"}
          </button>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Live web research with Perplexity. Takes about 1–3 minutes; tracks appear as they&apos;re verified.
            {tasteAnswered != null && tasteAnswered < 10 && (
              <>
                {" "}
                <Link href="/taste" className="font-medium text-[#c084fc] hover:text-[#d8b4fe]">
                  Take the 10-question taste quiz
                </Link>{" "}
                to tune every dig.
              </>
            )}
          </p>
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>
    </form>
  );
}
