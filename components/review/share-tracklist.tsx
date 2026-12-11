"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ShareLinkPanel } from "@/components/share/share-link";
import { toast } from "@/components/ui/toast";
import { updateGig } from "@/lib/gigs/client";
import type { Gig } from "@/lib/gigs/model";
import { MIX_URL_HINT, mixEmbed } from "@/lib/mix-embed";
import { EYEBROW_CLASS, FIELD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/**
 * The review's share card: a read-only tracklist link (`/t/<token>`) to get,
 * copy, renew or turn off, and the recorded mix on SoundCloud or Mixcloud
 * that the tracklist page plays (saved on the gig, checked as you type).
 */
export function ShareTracklist({ gig, onSaved }: { gig: Gig; onSaved: (gig: Gig) => void }) {
  return (
    <div className="flex flex-col gap-5">
      <ShareLinkPanel gigId={gig.id} scope="tracklist" />
      <MixLink gig={gig} onSaved={onSaved} />
    </div>
  );
}

function MixLink({ gig, onSaved }: { gig: Gig; onSaved: (gig: Gig) => void }) {
  const [value, setValue] = useState(gig.mix_url ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = value.trim();
  const valid = !trimmed || mixEmbed(trimmed) != null;
  const dirty = trimmed !== (gig.mix_url ?? "");

  async function save() {
    if (!valid) return setError(MIX_URL_HINT);
    setSaving(true);
    setError(null);
    try {
      const saved = await updateGig(gig.id, { mix_url: trimmed || null });
      // Keep anything typed while the save was in flight.
      setValue((current) => (current.trim() === trimmed ? (saved.mix_url ?? "") : current));
      onSaved(saved);
      toast({ title: saved.mix_url ? "Mix link saved" : "Mix link removed", description: saved.mix_url ? "The tracklist page plays it." : undefined });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the mix link");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor={`mix-url-${gig.id}`} className={EYEBROW_CLASS}>
        Recorded mix (SoundCloud or Mixcloud)
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id={`mix-url-${gig.id}`}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://soundcloud.com/you/your-set"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          aria-invalid={!valid}
          aria-describedby={`mix-url-${gig.id}-hint`}
          className={cn(FIELD_CLASS, !valid && "border-amber-300/60")}
        />
        <button type="submit" disabled={!dirty || saving} className={cn(SECONDARY_BUTTON_CLASS, "h-10 flex-shrink-0 px-4")} style={cohesiveSurfaceStyle()}>
          {saving && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
          {trimmed || !gig.mix_url ? "Save link" : "Remove link"}
        </button>
      </div>
      <p id={`mix-url-${gig.id}-hint`} className={cn("text-xs", error || !valid ? "text-amber-200" : "text-muted-foreground")} role={error ? "alert" : undefined}>
        {error ?? (valid ? "Shown as a player on the tracklist page. It loads from the provider only when a listener presses play." : MIX_URL_HINT)}
      </p>
    </form>
  );
}
