"use client";

/**
 * "Add a DJ set tracklist" for What's Next: a 1001Tracklists, YouTube or
 * SoundCloud link, or the pasted tracklist, sent to
 * `/api/recommendations/tracklists`, where it becomes a set that feeds the
 * Played-in-sets source. Rendered at the bottom of What's Next in
 * `CompatibilityCard`.
 */
import { useId, useState } from "react";
import { ListPlus, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { visitorFetch } from "@/lib/visitor-id";

const ACTION_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-2 text-xs font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

/** "Add a DJ set tracklist": a link or pasted text that feeds the Played-in-sets source. */
export function TracklistImport({ onAdded }: { onAdded: () => void }) {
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
        <button type="submit" disabled={busy || !value.trim()} className={ACTION_CLASS}>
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
