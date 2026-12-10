import { cn } from "@/lib/utils";

/** A toggle chip (aria-pressed): genre, theme and example picks on the brief. */
export function Chip({
  pressed,
  onClick,
  children,
  className,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
        pressed
          ? "border-[#a855f7]/60 bg-[#a855f7]/20 text-[#d8b4fe] hover:bg-[#a855f7]/30"
          : "border-border bg-zinc-950/60 text-muted-foreground hover:border-[#a855f7]/40 hover:bg-[#a855f7]/10 hover:text-[#c084fc]",
        className
      )}
    >
      {children}
    </button>
  );
}
