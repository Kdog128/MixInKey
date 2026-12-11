"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Headphones, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { DigApiError, fetchTaste, removeListening, syncListening, type TasteResponse } from "@/lib/dig/client";
import { LASTFM_PERIODS, periodLabel, type LastfmPeriod, type ListeningSignals } from "@/lib/dig/taste";
import { ACCENT_BUTTON_CLASS, FIELD_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

type Problem = { code: string | undefined; message: string };

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const updated = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

/**
 * Settings → Last.fm: the DJ's Last.fm username and a period; Save pulls
 * their top artists (`user.getTopArtists`) into the taste profile's
 * listening signals (`POST /api/taste/listening`), Remove drops them. An
 * unknown user or a server without a Last.fm key shows inline.
 */
export function LastfmConnection() {
  const [synced, setSynced] = useState<ListeningSignals | null | undefined>(undefined);
  const [username, setUsername] = useState("");
  const [period, setPeriod] = useState<LastfmPeriod>("12month");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  function show(taste: TasteResponse) {
    const lastfm = taste.learned.listening.lastfm ?? null;
    setSynced(lastfm);
    if (lastfm?.username) setUsername(lastfm.username);
    if (lastfm && (LASTFM_PERIODS as readonly string[]).includes(lastfm.period)) setPeriod(lastfm.period as LastfmPeriod);
  }

  useEffect(() => {
    fetchTaste()
      .then(show)
      .catch((err: unknown) => {
        setSynced(null);
        setProblem({ code: err instanceof DigApiError ? err.code : undefined, message: err instanceof Error ? err.message : "Couldn’t load your taste profile" });
      });
  }, []);

  async function run(kind: "save" | "remove", action: () => Promise<TasteResponse>) {
    setBusy(kind);
    setProblem(null);
    try {
      const taste = await action();
      show(taste);
      if (taste.toast) toast(taste.toast);
    } catch (err) {
      setProblem({ code: err instanceof DigApiError ? err.code : undefined, message: err instanceof Error ? err.message : "Something went wrong. Try again." });
    } finally {
      setBusy(null);
    }
  }

  const name = username.trim();
  // The first load fills in the saved username and period: no edits until then, so none get overwritten.
  // (Not while saving: a refused username keeps its focus for the fix.)
  const locked = synced === undefined;
  const userProblem = problem?.code === "not_found" || problem?.code === "empty";

  return (
    <section aria-labelledby="lastfm-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} data-testid="lastfm-connection">
      <div>
        <h2 id="lastfm-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Headphones className="size-4 text-[#c084fc]" />
          Last.fm
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Your most-scrobbled artists and their genres lean every new dig toward what you actually listen to. Read-only: MixInKey never posts to Last.fm.</p>
      </div>

      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (name) void run("save", () => syncListening({ source: "lastfm", username: name, period }));
        }}
      >
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Last.fm username</span>
          <input
            value={username}
            disabled={locked}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="your-username"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={userProblem || undefined}
            aria-describedby={problem ? "lastfm-problem" : undefined}
            className={cn(FIELD_CLASS, userProblem && "border-red-500/60")}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Top artists from</span>
          <select value={period} disabled={locked} onChange={(e) => setPeriod(e.target.value as LastfmPeriod)} className={FIELD_CLASS}>
            {LASTFM_PERIODS.map((p) => (
              <option key={p} value={p}>
                {capitalize(periodLabel(p))}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy != null || !name} className={cn(ACCENT_BUTTON_CLASS, "h-10 px-4")}>
          {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          {synced ? "Sync again" : "Save"}
        </button>
      </form>

      {problem && (
        <p id="lastfm-problem" role="alert" className={cn("text-sm", userProblem ? "text-red-300" : "text-amber-200")}>
          {problem.message}
        </p>
      )}

      {synced === undefined ? (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading your Last.fm connection" />
      ) : synced ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-400/30 bg-emerald-400/5 px-3 py-2" role="status" data-testid="lastfm-synced">
          <p className="min-w-0 text-sm text-foreground/85">
            <span className="font-medium text-emerald-200">{synced.artists.length} top artists</span> from {synced.label}
            {synced.updated_at && <span className="text-muted-foreground"> · synced {updated(synced.updated_at)}</span>}.{" "}
            <Link href="/taste" className="font-medium text-[#c084fc] hover:text-[#d8b4fe]">
              See them on Taste
            </Link>
          </p>
          <button type="button" disabled={busy != null} onClick={() => void run("remove", () => removeListening("lastfm"))} className={cn(SECONDARY_BUTTON_CLASS, "h-8 px-2.5 text-xs")} style={cohesiveSurfaceStyle()}>
            {busy === "remove" ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            Remove
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Not connected. Your username and top artists are stored with your taste profile; Remove or the Taste page’s Reset clears them.</p>
      )}
    </section>
  );
}
