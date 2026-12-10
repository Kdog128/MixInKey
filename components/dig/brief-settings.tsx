"use client";

import { useState } from "react";
import { Chip } from "@/components/dig/chip";
import { Slider } from "@/components/ui/slider";
import { CROWD_TYPES, GENRE_CHIPS, THEMES, type BriefSettings } from "@/lib/dig/brief";
import { EYEBROW_CLASS, FIELD_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const AGE = [18, 60] as const;
const DECADES = [1970, 2020] as const;
const ENERGY = [1, 10] as const;

function Field({ title, hint, children, className }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("flex min-w-0 flex-col gap-2", className)}>
      <legend className="mb-2 flex w-full items-baseline justify-between gap-2">
        <span className={EYEBROW_CLASS}>{title}</span>
        {hint && <span className="text-xs text-[#c084fc]">{hint}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

function Ticks({ labels }: { labels: readonly string[] }) {
  return (
    <div className="flex justify-between text-[10px] text-muted-foreground" aria-hidden="true">
      {labels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </div>
  );
}

/**
 * Krate's optional brief settings: theme, crowd (ages + type), decades,
 * energy range and genre chips. Reports only what the DJ touched — a slider
 * counts once moved — so untouched settings never reach the brief.
 */
export function BriefSettingsFields({ settings, onChange }: { settings: BriefSettings; onChange: (patch: Partial<BriefSettings>) => void }) {
  const customTheme = settings.theme && !(THEMES as readonly string[]).includes(settings.theme) ? settings.theme : "";
  // What's typed stays typed, even when it spells a chip on the way ("Summer" → "Summer party"); picking a chip clears it.
  const [typed, setTyped] = useState({ theme: settings.theme, draft: customTheme });
  if (typed.theme !== settings.theme) setTyped({ theme: settings.theme, draft: customTheme });
  const ages = [settings.ageMin ?? AGE[0], settings.ageMax ?? AGE[1]];
  const decades = [settings.decadeMin ?? DECADES[0], settings.decadeMax ?? DECADES[1]];
  const energy = [settings.energyMin ?? ENERGY[0], settings.energyMax ?? ENERGY[1]];
  const genres = settings.genres ?? [];
  const agesSet = settings.ageMin != null || settings.ageMax != null;
  const decadesSet = settings.decadeMin != null || settings.decadeMax != null;
  const energySet = settings.energyMin != null || settings.energyMax != null;

  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
      <Field title="Theme / holiday" className="md:col-span-2">
        <div className="flex flex-wrap gap-1.5">
          {THEMES.map((theme) => (
            <Chip key={theme} pressed={settings.theme === theme} onClick={() => onChange({ theme: settings.theme === theme ? undefined : theme })}>
              {theme}
            </Chip>
          ))}
        </div>
        <input
          value={typed.draft}
          onChange={(e) => {
            const theme = e.target.value || undefined;
            setTyped({ theme, draft: e.target.value });
            onChange({ theme });
          }}
          placeholder="or type your own theme"
          aria-label="Your own theme"
          maxLength={60}
          className={cn(FIELD_CLASS, "md:max-w-xs")}
        />
      </Field>

      <Field title="Crowd" hint={agesSet ? `${ages[0]} – ${ages[1]}${ages[1] >= 60 ? "+" : ""}` : "any age"} className="md:row-span-2">
        <Slider
          value={ages}
          onValueChange={([ageMin, ageMax]) => onChange({ ageMin, ageMax })}
          min={AGE[0]}
          max={AGE[1]}
          thumbLabels={["Youngest in the crowd", "Oldest in the crowd"]}
        />
        <select
          value={settings.crowdType ?? ""}
          onChange={(e) => onChange({ crowdType: e.target.value || undefined })}
          aria-label="Crowd type"
          className={cn(FIELD_CLASS, "[color-scheme:dark]")}
        >
          <option value="">Crowd type</option>
          {CROWD_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </Field>

      <Field title="Decades" hint={decadesSet ? `${decades[0]}s – ${decades[1]}s` : "any era"}>
        <Slider
          value={decades}
          onValueChange={([decadeMin, decadeMax]) => onChange({ decadeMin, decadeMax })}
          min={DECADES[0]}
          max={DECADES[1]}
          step={10}
          thumbLabels={["Earliest decade", "Latest decade"]}
          valueText={(v) => `${v}s`}
        />
        <Ticks labels={["70s", "80s", "90s", "00s", "10s", "20s"]} />
      </Field>

      <Field title="Energy range" hint={energySet ? `${energy[0]} → ${energy[1]} / 10` : "full range"}>
        <Slider
          value={energy}
          onValueChange={([energyMin, energyMax]) => onChange({ energyMin, energyMax })}
          min={ENERGY[0]}
          max={ENERGY[1]}
          thumbLabels={["Lowest energy", "Highest energy"]}
        />
        <Ticks labels={["warm-up", "peak"]} />
      </Field>

      <Field title="Genre / style chips" hint={genres.length > 0 ? `${genres.length} picked` : undefined} className="md:col-span-2">
        <div className="flex flex-wrap gap-1.5">
          {GENRE_CHIPS.map((genre) => {
            const on = genres.includes(genre);
            return (
              <Chip
                key={genre}
                pressed={on}
                onClick={() => {
                  const next = on ? genres.filter((g) => g !== genre) : [...genres, genre];
                  onChange({ genres: next.length > 0 ? next : undefined });
                }}
              >
                {genre}
              </Chip>
            );
          })}
        </div>
      </Field>
    </div>
  );
}
