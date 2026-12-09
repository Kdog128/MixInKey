"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2, LockKeyhole, LogOut, Mail, MailCheck, UserRound } from "lucide-react";
import { AccountClaim } from "@/components/settings/account-claim";
import { toast } from "@/components/ui/toast";
import { providerSignInUrl, sendSignInLink, signOut, takeAccountReturn, useAccountStatus } from "@/lib/account/client";
import { claimStep } from "@/lib/account/model";
import { ACCENT_BUTTON_CLASS, COHESIVE_INNER_CARD_CLASS, FIELD_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";
import { ACCOUNT_REQUIRED_EVENT } from "@/lib/visitor-id";

const PROVIDER_NAMES: Record<string, string> = { google: "Google", github: "GitHub", apple: "Apple", spotify: "Spotify", discord: "Discord", azure: "Microsoft" };
const providerName = (id: string) => PROVIDER_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

function SignIn({ providers, mock }: { providers: string[]; mock: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ email: string; mockLink: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      const res = await sendSignInLink(email.trim());
      setSent({ email: email.trim(), mockLink: res.mock_link });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Couldn’t send the sign-in email.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-2" role="status" data-testid="account-link-sent">
        <p className="flex items-center gap-2 text-sm text-foreground">
          <MailCheck className="size-4 text-emerald-300" aria-hidden="true" />
          Check your inbox at <span className="font-semibold">{sent.email}</span>. The link works once, in this browser.
        </p>
        {sent.mockLink && (
          <a href={sent.mockLink} className={cn(ACCENT_BUTTON_CLASS, "h-9 self-start px-3.5")} data-testid="account-mock-link">
            Open the sign-in link (mock mode)
          </a>
        )}
        <button type="button" onClick={() => setSent(null)} className="self-start text-xs font-medium text-[#c084fc] hover:text-[#d8b4fe]">
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) void send();
        }}
      >
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs font-medium text-foreground">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "account-problem" : undefined}
            className={cn(FIELD_CLASS, problem && "border-red-500/60")}
          />
        </label>
        <button type="submit" disabled={busy || !email.trim()} className={cn(ACCENT_BUTTON_CLASS, "h-10 px-4")}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
          Email me a sign-in link
        </button>
      </form>
      {problem && (
        <p id="account-problem" role="alert" className="text-sm text-red-300">
          {problem}
        </p>
      )}
      {providers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">or</span>
          {providers.map((provider) => (
            <a key={provider} href={providerSignInUrl(provider)} className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-3.5")} style={cohesiveSurfaceStyle()}>
              Continue with {providerName(provider)}
              {mock && <span className="text-[10px] uppercase tracking-wide text-muted-foreground">mock</span>}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * This browser still holds an account's visitor id but isn't signed in to it
 * (the session ended or the cookie went), so the app refuses it: sign in
 * again, or go back to a guest id here (the account's data stays put).
 */
function LockedNotice() {
  const [leaving, setLeaving] = useState(false);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-amber-400/30 bg-amber-950/30 p-4 sm:flex-row sm:items-center sm:justify-between" role="status" data-testid="account-locked">
      <p className="flex items-start gap-2 text-sm text-amber-100">
        <LockKeyhole className="mt-0.5 size-4 flex-shrink-0 text-amber-300" aria-hidden="true" />
        <span>This browser’s gigs and sets belong to an account. Sign in with it below to open them here, or start fresh as a guest; the account keeps its data.</span>
      </p>
      <button
        type="button"
        disabled={leaving}
        onClick={() => {
          setLeaving(true);
          void signOut().catch(() => setLeaving(false));
        }}
        className={cn(SECONDARY_BUTTON_CLASS, "h-9 flex-shrink-0 self-start px-3.5 sm:self-auto")}
        style={cohesiveSurfaceStyle()}
      >
        {leaving && <Loader2 className="size-4 animate-spin" />}
        Start fresh as a guest
      </button>
    </div>
  );
}

/**
 * App-wide, once per page: when an API refuses this browser's visitor id
 * because it belongs to an account (`ACCOUNT_REQUIRED_EVENT`), say so and
 * point to Settings (which shows `LockedNotice`; no toast there).
 */
export function AccountRequiredToast() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname?.startsWith("/settings")) return;
    const announce = () =>
      toast({ title: "This browser’s data belongs to an account", description: "Sign in on Settings to open it here, or start fresh there as a guest.", variant: "destructive" });
    window.addEventListener(ACCOUNT_REQUIRED_EVENT, announce);
    return () => window.removeEventListener(ACCOUNT_REQUIRED_EVENT, announce);
  }, [pathname]);
  return null;
}

/**
 * Settings → Account (Supabase Auth behind `ACCOUNTS`): guest mode explained,
 * sign in by email link or provider, who's signed in, sign out, and the claim
 * of this browser's data (`AccountClaim`). Renders nothing while the flag is
 * off (or still loading), so production stays as it was.
 */
export function AccountCard() {
  const { status, clientId, reload } = useAccountStatus();
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const back = takeAccountReturn();
    if (back) toast(back);
  }, []);

  if (!status?.enabled) return null;
  const user = status.user;

  return (
    <section aria-labelledby="account-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} data-testid="account-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="account-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
            <UserRound className="size-4 text-[#a78bfa]" />
            Account
            <span className="rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground ring-1 ring-border">Optional</span>
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {user
              ? "Your account keeps your gigs, sets and taste in one place and opens them on every device you sign in on."
              : "You’re in guest mode: everything you make lives with this browser, and that keeps working if you never sign in. Sign in to keep it in an account and open it on your other devices."}
          </p>
        </div>
        {status.mock && <span className="flex-shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground ring-1 ring-border">Mock</span>}
      </div>

      {status.missing.length > 0 ? (
        <p className="text-sm text-amber-200">Accounts are switched on but not set up on this server yet. Missing: {status.missing.join(", ")}. See docs/ACCOUNTS_SETUP.md.</p>
      ) : !user ? (
        <>
          {status.locked && <LockedNotice />}
          <div className={cn(COHESIVE_INNER_CARD_CLASS, "p-4")} style={cohesiveSurfaceStyle()}>
            <SignIn providers={status.providers} mock={status.mock} />
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground" data-testid="account-signed-in">
              Signed in as <span className="font-semibold">{user.email ?? "your account"}</span>
            </p>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => {
                setSigningOut(true);
                void signOut().catch(() => setSigningOut(false));
              }}
              className={cn(SECONDARY_BUTTON_CLASS, "h-9 px-3.5")}
              style={cohesiveSurfaceStyle()}
            >
              {signingOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
              Sign out
            </button>
          </div>
          {status.needs_update ? (
            <p className="text-sm text-amber-200">Claiming data needs this site’s database update. Until then your data stays with this browser, as in guest mode.</p>
          ) : (
            status.preview && <AccountClaim step={claimStep(status.preview, clientId)} email={user.email ?? "your account"} clientId={clientId} onClaimed={reload} />
          )}
        </>
      )}
    </section>
  );
}
