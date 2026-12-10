/**
 * Browser side of backup and restore (the Settings page): download the
 * visitor's backup, restore a file or a backup link (merge or replace;
 * gzipped on the way up where the browser can), and manage the backup link.
 * Visitor-scoped calls go through `visitorFetch`; pulling a link needs no
 * visitor (the link is the key).
 *
 * Failures throw `BackupApiError` with the server's message. Used by
 * `components/settings/backup-restore.tsx`. Key exports: `downloadBackup`,
 * `readBackupFile`, `restoreBackup`, `pullBackup`, `fetchBackupLink`,
 * `makeBackupLink`, `turnOffBackupLink`, `backupLinkUrl`, `tokenFromLink`,
 * `restoreSummary`, `BackupApiError`, `RestoreResult`.
 */
import { BACKUP_TABLES, TABLE_LABELS, type BackupTable } from "@/lib/backup/format";
import type { RestoreMode, TableCounts } from "@/lib/backup/plan";
import { visitorFetch } from "@/lib/visitor-id";

export type { RestoreMode };

export interface RestoreResult {
  mode: RestoreMode;
  tables: Record<BackupTable, TableCounts>;
  missing: BackupTable[];
}

export class BackupApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = "BackupApiError";
  }
}

async function failure(res: Response): Promise<BackupApiError> {
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  return new BackupApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code);
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await visitorFetch(path, { method, ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  if (!res.ok) throw await failure(res);
  return res.json() as Promise<T>;
}

/** Saves the visitor's backup as `mixinkey-backup-YYYY-MM-DD.json`. */
export async function downloadBackup(): Promise<void> {
  const res = await visitorFetch("/api/backup");
  if (!res.ok) throw await failure(res);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "mixinkey-backup.json";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A picked file's JSON, or a plain-English error. */
export async function readBackupFile(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new BackupApiError(`${file.name} isn't a backup file (it isn't JSON).`, 400);
  }
}

/** Restores a parsed backup; the upload is gzipped when the browser can (`CompressionStream`). */
export async function restoreBackup(backup: unknown, mode: RestoreMode): Promise<RestoreResult> {
  const json = JSON.stringify({ mode, backup });
  const gzip = typeof CompressionStream === "function";
  const body = gzip ? await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).blob() : json;
  const res = await visitorFetch("/api/backup/import", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(gzip && { "x-backup-encoding": "gzip" }) },
    body,
  });
  if (!res.ok) throw await failure(res);
  return res.json() as Promise<RestoreResult>;
}

/** The token in a backup link (`…/api/backup/pull/<token>`) or a bare token, else null. */
export function tokenFromLink(input: string): string | null {
  const text = input.trim();
  const token = /\/api\/backup\/pull\/([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? text;
  return /^[A-Za-z0-9_-]{22,64}$/.test(token) ? token : null;
}

export const backupLinkUrl = (origin: string, token: string) => `${origin}/api/backup/pull/${token}`;

/** The backup behind a link (another device's data). */
export async function pullBackup(linkOrToken: string): Promise<unknown> {
  const token = tokenFromLink(linkOrToken);
  if (!token) throw new BackupApiError("That doesn't look like a backup link. Copy it from Settings → Backup & restore on the other device.", 400);
  const res = await fetch(`/api/backup/pull/${token}`, { cache: "no-store" });
  if (!res.ok) throw await failure(res);
  return res.json();
}

export const fetchBackupLink = () => call<{ token: string | null }>("/api/backup/token");
export const makeBackupLink = (rotate = false) => call<{ token: string }>("/api/backup/token", "POST", { rotate });
export const turnOffBackupLink = () => call<{ token: null }>("/api/backup/token", "DELETE");

/** The order a DJ reads a summary in: gigs first, then their venues (restored before them), then the rest. */
const SUMMARY_ORDER: readonly BackupTable[] = ["gigs", "venues", ...BACKUP_TABLES.filter((table) => table !== "gigs" && table !== "venues")];

/** "Added 7 gigs, 2 venues, 134 pool tracks and 2 sets. 3 were already here." */
export function restoreSummary(result: Pick<RestoreResult, "tables">): string {
  const parts = SUMMARY_ORDER.filter((table) => result.tables[table]?.added > 0).map((table) => {
    const n = result.tables[table].added;
    return `${n} ${TABLE_LABELS[table][n === 1 ? 0 : 1]}`;
  });
  const skipped = BACKUP_TABLES.reduce((sum, table) => sum + (result.tables[table]?.skipped ?? 0), 0);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  const added = list ? `Added ${list}.` : "Nothing new to add.";
  return skipped > 0 ? `${added} ${skipped} ${skipped === 1 ? "was" : "were"} already here.` : added;
}
