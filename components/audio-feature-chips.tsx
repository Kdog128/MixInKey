import { cn } from "@/lib/utils";

/** 0–1 → "7" (out of 10, Krate's energy meter scale). */
const outOfTen = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 10);

function FeatureChip({ label, value }: { label: string; value: number }) {
  const score = outOfTen(value);
  return (
    <span
      className="relative inline-flex h-5 items-center overflow-hidden rounded-full border border-border px-2 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
      aria-label={`${label} ${score} of 10`}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#a855f7]/25 to-[#3b82f6]/25" style={{ width: `${score * 10}%` }} />
      <span aria-hidden="true" className="relative">
        {label} <span className="text-foreground">{score}</span>
      </span>
    </span>
  );
}

/**
 * Energy and danceability (0–1, from ReccoBeats or research) as two small
 * chips, each filled to its value; renders nothing for missing values. Shared:
 * Dig's pool and bench use it, and any track card can.
 */
export function AudioFeatureChips({
  energy,
  danceability,
  className,
}: {
  energy: number | null | undefined;
  danceability: number | null | undefined;
  className?: string;
}) {
  if (energy == null && danceability == null) return null;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {energy != null && <FeatureChip label="Energy" value={energy} />}
      {danceability != null && <FeatureChip label="Dance" value={danceability} />}
    </span>
  );
}
