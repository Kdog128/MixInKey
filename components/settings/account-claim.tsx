"use client";

import { useEffect, useState } from "react";
import { ArrowRightLeft, CheckCircle2, Laptop, Loader2, ShieldAlert, UserRound } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { AccountApiError, claimData, switchToAccount } from "@/lib/account/client";
import { claimTableLabel, countsSummary, otherTables, type ClaimCounts, type ClaimStep } from "@/lib/account/model";
import { ACCENT_BUTTON_CLASS, COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, SECONDARY_BUTTON_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Rows the preview lists, in the order a DJ thinks of them. */
const PREVIEW_ROWS = ["gigs", "venues", "setlists", "gig_pool_tracks", "gig_bench_tracks", "favorites", "track_reactions", "perform_sessions", "comparison_history", "taste_profiles"] as const;

function CountsTable({ columns }: { columns: { label: string; icon: typeof Laptop; counts: ClaimCounts }[] }) {
  const others = [...new Set(columns.flatMap((c) => otherTables(c.counts)))].sort();
  const rows = [...PREVIEW_ROWS.filter((table) => columns.some((c) => (c.counts[table] ?? 0) > 0)), ...others];
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing saved yet.</p>;
  return (
    <table className="w-full text-sm" data-testid="account-preview">
      <thead>
        <tr className={EYEBROW_CLASS}>
          <th className="pb-1.5 text-left font-semibold">
            <span className="sr-only">What</span>
          </th>
          {columns.map(({ label, icon: Icon }) => (
            <th key={label} className="pb-1.5 pl-3 text-right font-semibold">
              <span className="inline-flex items-center gap-1">
                <Icon className="size-3" aria-hidden="true" />
                {label}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-white/5">
        {rows.map((table) => (
          <tr key={table}>
            <th scope="row" className="py-1.5 text-left font-normal text-foreground/85">
              {claimTableLabel(table)[1].charAt(0).toUpperCase() + claimTableLabel(table)[1].slice(1)}
            </th>
            {columns.map(({ label, counts }) => (
              <td key={label} className="py-1.5 pl-3 text-right tabular-nums text-foreground">
                {counts[table] ?? 0}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Action = { kind: "claim" | "merge" | "adopt"; confirm: string; button: string };

/**
 * Settings → Account, signed in: what happens to this browser's data — the
 * one-time claim (first device), merge or switch (another device), or where
 * things stand — always with a preview of counts and a confirm step.
 */
export function AccountClaim({ step, email, clientId, onClaimed }: { step: ClaimStep; email: string; clientId: string; onClaimed: () => Promise<void> }) {
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  // A device whose data was merged earlier (e.g. the page reloaded mid-way) switches to the account's id.
  useEffect(() => {
    if (step.kind === "merged") switchToAccount(step.canonical, { rememberGuest: false });
  }, [step]);

  async function run(action: Action) {
    setBusy(true);
    try {
      if (action.kind === "adopt" && "canonical" in step) return switchToAccount(step.canonical, { rememberGuest: true });
      const result = await claimData(action.kind === "merge" ? "merge" : "claim");
      if (result.status === "taken") throw new AccountApiError("This browser’s data already belongs to another account.", 409);
      if (result.status !== "needs_merge") {
        toast({
          title: result.status === "merged" ? "Merged into your account" : "Claimed for your account",
          description: `${countsSummary(result.moved)} now ${result.status === "merged" ? "moved to" : "belong to"} ${email}.`,
        });
        if (result.canonical_client_id !== clientId) return switchToAccount(result.canonical_client_id, { rememberGuest: false });
      }
      await onClaimed();
    } catch (err) {
      toast({ title: "Couldn’t claim your data", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    }
    setBusy(false);
    setPending(null);
  }

  const confirmRow = pending && (
    <div className="flex flex-col gap-3 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3" role="alertdialog" aria-labelledby="account-confirm" data-testid="account-confirm">
      <p id="account-confirm" className="flex gap-2 text-sm text-amber-100">
        <ShieldAlert className="mt-0.5 size-4 flex-shrink-0 text-amber-300" aria-hidden="true" />
        {pending.confirm}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void run(pending)} disabled={busy} className={cn(ACCENT_BUTTON_CLASS, "h-9 px-3.5")} autoFocus>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {pending.button}
        </button>
        <button type="button" onClick={() => setPending(null)} disabled={busy} className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-3.5")} style={cohesiveSurfaceStyle()}>
          Cancel
        </button>
      </div>
    </div>
  );

  const offer = (action: Action, label: string, primary = true) => (
    <button
      type="button"
      onClick={() => setPending(action)}
      disabled={busy || pending != null}
      className={cn(primary ? ACCENT_BUTTON_CLASS : SECONDARY_BUTTON_CLASS, "h-10 px-4")}
      style={primary ? undefined : cohesiveSurfaceStyle()}
    >
      {label}
    </button>
  );

  const panel = (children: React.ReactNode) => (
    <div className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-3 p-4")} style={cohesiveSurfaceStyle()} data-testid={`account-step-${step.kind}`}>
      {children}
    </div>
  );

  switch (step.kind) {
    case "claim":
      return panel(
        <>
          <p className="text-sm text-foreground">
            Claim what this browser has made so it belongs to <span className="font-semibold">{email}</span> and opens on your other devices.
          </p>
          <CountsTable columns={[{ label: "This browser", icon: Laptop, counts: step.device }]} />
          {confirmRow ??
            offer(
              { kind: "claim", button: "Yes, claim it", confirm: `Claim ${countsSummary(step.device)} for ${email}? This is a one-time move: this browser’s data will belong to the account from now on.` },
              "Claim this browser’s data"
            )}
        </>
      );
    case "choose":
      return panel(
        <>
          <p className="text-sm text-foreground">
            Your account already has data, and so does this browser. Merge this browser’s into the account, or switch this browser to the account’s and leave its guest data here.
          </p>
          <CountsTable
            columns={[
              { label: "This browser", icon: Laptop, counts: step.device },
              { label: "Your account", icon: UserRound, counts: step.account },
            ]}
          />
          {confirmRow ?? (
            <div className="flex flex-wrap gap-2">
              {offer(
                {
                  kind: "merge",
                  button: "Yes, merge",
                  confirm: `Move ${countsSummary(step.device)} into ${email}? Favorites the account already has and a second taste profile stay behind (the account’s win). This can’t be undone.`,
                },
                "Merge into my account"
              )}
              {offer(
                {
                  kind: "adopt",
                  button: "Yes, switch",
                  confirm: `Show your account’s data in this browser? This browser’s guest data (${countsSummary(step.device)}) stays here untouched and comes back when you sign out.`,
                },
                "Use my account’s data here",
                false
              )}
            </div>
          )}
        </>
      );
    case "adopt":
      return panel(
        <>
          <p className="text-sm text-foreground">Your account has data from another device. Use it in this browser too.</p>
          <CountsTable columns={[{ label: "Your account", icon: UserRound, counts: step.account }]} />
          {confirmRow ??
            offer({ kind: "adopt", button: "Yes, switch", confirm: `Show ${countsSummary(step.account)} from ${email} in this browser?` }, "Use my account’s data here")}
        </>
      );
    case "linked":
      return panel(
        <>
          <p className="flex items-center gap-2 text-sm text-foreground" data-testid="account-linked">
            <CheckCircle2 className="size-4 text-emerald-300" aria-hidden="true" />
            This browser uses your account’s data: {countsSummary(step.account)}.
          </p>
          <p className="text-xs text-muted-foreground">Sign in on another device with the same email to open it there. Signing out takes this browser back to its own guest data, if it had any; sign in again to get your account’s data back.</p>
        </>
      );
    case "merged":
      return panel(
        <p className="flex items-center gap-2 text-sm text-foreground">
          <ArrowRightLeft className="size-4 text-[#a78bfa]" aria-hidden="true" />
          This browser’s data was merged into your account. Switching to it…
        </p>
      );
    case "taken":
      return panel(
        <p className="text-sm text-amber-200">
          This browser’s data belongs to a different account. Sign out and sign in with that account, or keep using this browser as a guest.
        </p>
      );
  }
}
