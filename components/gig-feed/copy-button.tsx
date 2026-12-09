"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Copies `text` and says so for two seconds. */
export function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setState("copied"),
          () => setState("failed")
        )
      }
      className={cn(
        SECONDARY_BUTTON_CLASS,
        "flex-shrink-0 px-2.5 py-1.5 text-xs",
        className,
        state === "copied" && "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
      )}
      style={cohesiveSurfaceStyle()}
    >
      {state === "copied" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy blocked" : label}</span>
    </button>
  );
}
