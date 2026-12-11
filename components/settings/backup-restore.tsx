"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, DatabaseBackup, Download, Link2, Loader2, RefreshCw, Unlink, Upload } from "lucide-react";
import { toast } from "@/components/ui/toast";
import {
  backupLinkUrl,
  BackupApiError,
  downloadBackup,
  fetchBackupLink,
  makeBackupLink,
  pullBackup,
  readBackupFile,
  restoreBackup,
  restoreSummary,
  turnOffBackupLink,
  type RestoreMode,
  type RestoreResult,
} from "@/lib/backup/client";
import { TABLE_LABELS } from "@/lib/backup/format";
import {
  ACCENT_BUTTON_CLASS,
  COHESIVE_INNER_CARD_CLASS,
  EYEBROW_CLASS,
  FIELD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const SMALL = cn(SECONDARY_BUTTON_CLASS, "h-8 px-2.5 text-xs");
const BUTTON = cn(SECONDARY_BUTTON_CLASS, "h-10 px-4");

const MODES: { mode: RestoreMode; label: string; hint: string }[] = [
  { mode: "merge", label: "Merge", hint: "Adds what’s missing and keeps everything you have here." },
  { mode: "replace", label: "Replace", hint: "Deletes everything here first, then restores the backup." },
];

const message = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

/** A backup waiting for "Replace everything" (replace mode asks first). */
interface Pending {
  from: string;
  backup: unknown;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-3 p-4")} style={cohesiveSurfaceStyle()} role="group" aria-label={title}>
      <h3 className={EYEBROW_CLASS}>{title}</h3>
      {children}
    </div>
  );
}

function RestoreNote({ result }: { result: RestoreResult }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-emerald-400/30 bg-emerald-400/5 px-3 py-2 text-sm" role="status" data-testid="restore-result">
      <p className="font-medium text-emerald-200">{result.mode === "replace" ? "Replaced with the backup" : "Restore finished"}</p>
      <p className="text-foreground/85">{restoreSummary(result)}</p>
      {result.missing.length > 0 && (
        <p className="text-xs text-amber-200">Left out until this site gets its database update: {result.missing.map((table) => TABLE_LABELS[table][1]).join(", ")}.</p>
      )}
    </div>
  );
}

/** "Your backup link": make, copy, replace or turn off the read-only link to this visitor's backup. */
function BackupLink() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = token ? backupLinkUrl(window.location.origin, token) : null;

  useEffect(() => {
    fetchBackupLink()
      .then(({ token }) => setToken(token))
      .catch((err) => {
        setToken(null);
        setError(message(err));
      });
  }, []);

  async function change(action: () => Promise<{ token: string | null }>, done?: string) {
    setBusy(true);
    try {
      setToken((await action()).token);
      setError(null);
      if (done) toast({ title: done, description: "The old link stops working. Update any device or job that used it." });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Block title="Backup link">
      <p className="text-sm text-muted-foreground">Pull your data onto another device, or let a scheduled job fetch a copy. Anyone with the link can download your data (not change it).</p>
      {error && <p className="text-sm text-amber-200">{error}</p>}
      {token === undefined ? (
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading the backup link" />
      ) : url ? (
        <div className="flex min-w-0 flex-col gap-2" data-testid="backup-link">
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Backup link" className={cn(FIELD_CLASS, "font-mono text-xs")} data-testid="backup-url" />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={SMALL}
              style={cohesiveSurfaceStyle()}
              onClick={() => {
                void navigator.clipboard?.writeText(url).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} disabled={busy} onClick={() => void change(() => makeBackupLink(true), "New backup link")} title="A fresh link; the old one stops working">
              <RefreshCw className="size-3.5" />
              New link
            </button>
            <button type="button" className={SMALL} style={cohesiveSurfaceStyle()} disabled={busy} onClick={() => void change(turnOffBackupLink)}>
              <Unlink className="size-3.5" />
              Turn off
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={cn(BUTTON, "self-start")} style={cohesiveSurfaceStyle()} disabled={busy} onClick={() => void change(() => makeBackupLink())}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
          Make a backup link
        </button>
      )}
    </Block>
  );
}

/** Settings → Backup & restore: download everything, restore a file or a backup link (merge or replace), and the backup link. */
export function BackupRestore() {
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [busy, setBusy] = useState<"download" | "restore" | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (pending) cancelButton.current?.focus();
  }, [pending]);

  async function download() {
    setBusy("download");
    setError(null);
    try {
      await downloadBackup();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  }

  async function restore(backup: unknown) {
    if (busy != null) return; // a safety download (or another restore) is still running
    setBusy("restore");
    setPending(null);
    try {
      const done = await restoreBackup(backup, mode);
      setResult(done);
      toast({ title: done.mode === "replace" ? "Replaced with the backup" : "Restore finished", description: restoreSummary(done) });
    } catch (err) {
      setError(message(err));
      toast({ title: "Restore failed", description: message(err).slice(0, 160), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  /** Reads a backup from `load`, then restores it (replace mode asks first). */
  async function start(from: string, load: () => Promise<unknown>) {
    setError(null);
    setResult(null);
    setBusy("restore");
    let backup: unknown;
    try {
      backup = await load();
    } catch (err) {
      setBusy(null);
      setError(message(err));
      if (err instanceof BackupApiError && err.status === 429) toast({ title: "Slow down", description: message(err) });
      return;
    }
    setBusy(null);
    if (mode === "replace") setPending({ from, backup });
    else await restore(backup);
  }

  const hint = MODES.find((m) => m.mode === mode)!.hint;

  return (
    <section aria-labelledby="backup-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} data-testid="backup-restore">
      <div>
        <h2 id="backup-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <DatabaseBackup className="size-4 text-[#c084fc]" />
          Backup &amp; restore
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Everything you’ve made here — gigs with their pools, sets, reviews and perform logs, favorites, history, reactions and your taste profile — as one JSON file.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Block title="Download">
          <p className="text-sm text-muted-foreground">A copy of everything as it is right now. Keep it somewhere safe.</p>
          <button type="button" onClick={() => void download()} disabled={busy != null} className={cn(ACCENT_BUTTON_CLASS, "h-10 self-start px-4")}>
            {busy === "download" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Download backup
          </button>
        </Block>

        <BackupLink />
      </div>

      <Block title="Restore">
        <div role="radiogroup" aria-label="Restore mode" className="flex w-full gap-1 rounded-xl border border-border p-1 sm:w-fit" style={cohesiveSurfaceStyle()}>
          {MODES.map((m) => (
            <button
              key={m.mode}
              type="button"
              role="radio"
              aria-checked={m.mode === mode}
              onClick={() => {
                setMode(m.mode);
                setPending(null);
              }}
              className={cn(
                "flex-1 rounded-lg px-4 py-1.5 text-sm font-medium transition-colors sm:flex-none",
                m.mode === mode ? "bg-[#a855f7]/20 text-[#e9d5ff]" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{hint}</p>

        <div className="grid gap-3 md:grid-cols-[auto_1fr] md:items-end">
          <button type="button" className={BUTTON} style={cohesiveSurfaceStyle()} disabled={busy != null} onClick={() => fileInput.current?.click()}>
            {busy === "restore" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Restore from a file…
          </button>
          <form
            className="flex min-w-0 flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) void start("the other device’s backup", () => pullBackup(link));
            }}
          >
            <label htmlFor="backup-pull" className="text-xs text-muted-foreground">
              Or pull from another device — paste its backup link
            </label>
            <div className="flex min-w-0 gap-2">
              <input id="backup-pull" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/api/backup/pull/…" className={cn(FIELD_CLASS, "font-mono text-xs")} autoComplete="off" spellCheck={false} />
              <button type="submit" className={cn(BUTTON, "flex-shrink-0")} style={cohesiveSurfaceStyle()} disabled={busy != null || !link.trim()}>
                Pull
              </button>
            </div>
          </form>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-label="Backup file"
          data-testid="backup-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void start(file.name, () => readBackupFile(file));
          }}
        />

        {pending && (
          <div className="flex flex-col gap-2 rounded-lg border border-amber-400/40 bg-amber-400/5 px-3 py-2.5" role="alertdialog" aria-labelledby="replace-title" aria-describedby="replace-body">
            <p id="replace-title" className="text-sm font-semibold text-amber-100">
              Replace everything here?
            </p>
            <p id="replace-body" className="text-sm text-foreground/85">
              Your gigs, sets, favorites, history, reactions, taste profile and perform logs on this device are deleted, then {pending.from} is restored. Download a backup first if you might want them back.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={cn(BUTTON, "border-amber-400/50 text-amber-100 hover:border-amber-300 hover:bg-amber-400/10 hover:text-amber-50")}
                disabled={busy != null}
                onClick={() => void restore(pending.backup)}
              >
                {busy === "download" ? "Finishing the download…" : "Replace everything"}
              </button>
              <button ref={cancelButton} type="button" className={BUTTON} style={cohesiveSurfaceStyle()} onClick={() => setPending(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="text-sm text-amber-200" role="alert">
            {error}
          </p>
        )}
        {result && <RestoreNote result={result} />}
      </Block>
    </section>
  );
}
