/** A form control with a small label above it and an optional hint below (the gig forms' field layout). */
export function LabeledField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-[11px] leading-snug text-muted-foreground/70">{hint}</span>}
    </label>
  );
}
