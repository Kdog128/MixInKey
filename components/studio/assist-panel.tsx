"use client";

import { Check, Loader2, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { assistInputKey, currentSuggestions, type AssistInput, type AssistResponse, type AssistSuggestion } from "@/lib/studio/assist";
import { visitorRequestHeaders } from "@/lib/visitor-id";
import { COHESIVE_INNER_CARD_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/**
 * Asks for mashup and re-edit ideas from the two tracks' structure. Nothing
 * changes until the user applies a suggestion.
 */
export function AssistPanel({
  input,
  onApply,
  blockedReason = () => null,
}: {
  input: AssistInput;
  onApply: (suggestion: AssistSuggestion) => void;
  /** Why a suggestion can't be applied yet (e.g. its deck has no stems), or null. */
  blockedReason?: (suggestion: AssistSuggestion) => string | null;
}) {
  const [state, setState] = useState<{ loading: boolean; key: string | null; response: AssistResponse | null; error: string | null }>({
    loading: false,
    key: null,
    response: null,
    error: null,
  });
  const [applied, setApplied] = useState<Set<number>>(new Set());
  const key = assistInputKey(input);
  const latestKey = useRef(key);
  useEffect(() => {
    latestKey.current = key;
  });

  async function ask() {
    const askedFor = key;
    setState({ loading: true, key: askedFor, response: null, error: null });
    setApplied(new Set());
    try {
      const res = await fetch("/api/studio/suggest", {
        method: "POST",
        headers: visitorRequestHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error();
      const response = (await res.json()) as AssistResponse;
      // A track changed while Claude was thinking: these bar ranges belong to the old grid.
      if (latestKey.current !== askedFor) return setState((s) => ({ ...s, loading: false }));
      setState({ loading: false, key: askedFor, response, error: null });
    } catch {
      setState({ loading: false, key: askedFor, response: null, error: "Couldn't get ideas right now. Try again." });
    }
  }

  const response = currentSuggestions(state, key);
  return (
    <section aria-label="Ideas" className={cn(COHESIVE_INNER_CARD_CLASS, "flex min-w-0 flex-col gap-3 p-4")} style={cohesiveSurfaceStyle()}>
      <div className="flex flex-wrap items-start gap-2.5">
        <Sparkles className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold tracking-wide text-foreground">Ideas</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground/80">
            Where the vocal should land and which edits help. Sends bars, sections, BPM and key only, never audio.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void ask()}
          disabled={state.loading}
          className="inline-flex items-center gap-2 rounded-lg border border-[#a855f7]/30 bg-[#a855f7]/10 px-3 py-1.5 text-xs font-semibold text-[#c084fc] transition-[colors,box-shadow,border-color] hover:border-[#a855f7]/50 hover:bg-[#a855f7]/20 hover:shadow-[0_0_16px_rgba(168,85,247,0.4)] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
        >
          {state.loading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
          {response ? "Ask again" : "Suggest ideas"}
        </button>
      </div>

      {state.error && <p className="text-xs text-red-400">{state.error}</p>}

      {response && (
        <>
          <p className="text-[11px] text-muted-foreground">
            <span className="mr-1.5 rounded-full border border-border px-2 py-0.5 font-semibold text-foreground">
              {response.source === "claude" ? "Claude" : "Rule-based"}
            </span>
            {response.note ?? (response.source === "claude" ? "Suggestions only. Nothing changes until you apply one." : "Set ANTHROPIC_API_KEY for Claude's ideas.")}
          </p>
          {response.suggestions.length === 0 ? (
            <p className="text-xs text-muted-foreground">No ideas for this pair.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {response.suggestions.map((s, i) => {
                const blocked = applied.has(i) ? null : blockedReason(s);
                return (
                <li key={i} className="flex items-start gap-3 rounded-lg border border-border px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{s.title}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{s.reason}</p>
                    {blocked && <p className="mt-1 text-[11px] leading-snug text-amber-300/90">{blocked}</p>}
                  </div>
                  <button
                    type="button"
                    disabled={applied.has(i) || blocked != null}
                    onClick={() => {
                      onApply(s);
                      setApplied((prev) => new Set(prev).add(i));
                    }}
                    className={cn(
                      "inline-flex flex-shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors",
                      applied.has(i)
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-border text-[#c084fc] hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10"
                    )}
                  >
                    {applied.has(i) ? <Check className="size-3" /> : null}
                    {applied.has(i) ? "Applied" : "Apply"}
                  </button>
                </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
