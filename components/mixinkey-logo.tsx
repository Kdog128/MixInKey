import { Headphones } from "lucide-react";
import { cn } from "@/lib/utils";

interface MixInKeyLogoProps {
  className?: string;
  /** Extra classes for the wordmark text (e.g. the sidebar's reveal on hover). */
  wordmarkClassName?: string;
}

/** The headphones mark and the "MixInKey" wordmark (sidebar). */
export function MixInKeyLogo({ className, wordmarkClassName }: MixInKeyLogoProps) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <Headphones aria-hidden className="size-5 shrink-0" />
      <span className={cn("truncate text-base font-semibold tracking-tight md:text-lg", wordmarkClassName)}>MixInKey</span>
    </span>
  );
}
