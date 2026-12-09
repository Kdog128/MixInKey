/**
 * Route plumbing for `app/api/backup/**`: the database wrapper (a
 * `BackupError` becomes `{ error, code? }` with its status), the download
 * response, reading a restore upload (JSON, or gzip with `x-backup-encoding:
 * gzip`, capped), and the rate limits — per visitor on the owner routes, per
 * IP (hashed, never stored raw) and per token on the public pull route.
 * Nothing here is cached.
 *
 * Key exports: `withBackupDb`, `backupDownload`, `readRestoreBody`,
 * `limitOwner`, `limitPull`, `BACKUP_ENCODING_HEADER`.
 */
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { MAX_BACKUP_BYTES, parseBackup, type Backup } from "@/lib/backup/format";
import { BackupError } from "@/lib/backup/store";
import { withGigsDb } from "@/lib/gigs/http";
import { RateLimiter } from "@/lib/requests/rate-limit";

export const BACKUP_ENCODING_HEADER = "x-backup-encoding";

const NO_STORE = { "Cache-Control": "no-store" };

export function withBackupDb(handler: (db: SupabaseClient) => Promise<Response>): Promise<Response> {
  return withGigsDb(async (db) => {
    try {
      const response = await handler(db);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (err) {
      if (!(err instanceof BackupError)) throw err;
      return NextResponse.json({ error: err.message, ...(err.code && { code: err.code }) }, { status: err.status, headers: NO_STORE });
    }
  });
}

/** The backup as a file download: `mixinkey-backup-YYYY-MM-DD.json`. */
export function backupDownload(backup: Backup): Response {
  const date = backup.exported_at.slice(0, 10);
  return new NextResponse(JSON.stringify(backup), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="mixinkey-backup-${date}.json"`,
      ...NO_STORE,
    },
  });
}

const restoreSchema = z.object({ mode: z.enum(["merge", "replace"]), backup: z.unknown() });

const tooBig = () => NextResponse.json({ error: `The backup is too big (at most ${MAX_BACKUP_BYTES / 1024 / 1024} MB).` }, { status: 413 });
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

/** `{ mode, backup }` from a restore request, checked, or the response to send instead. */
export async function readRestoreBody(request: Request): Promise<{ mode: "merge" | "replace"; backup: Backup } | { response: Response }> {
  const declared = Number(request.headers.get("content-length"));
  if (declared > MAX_BACKUP_BYTES) return { response: tooBig() };
  let raw = Buffer.from(await request.arrayBuffer());
  if (request.headers.get(BACKUP_ENCODING_HEADER) === "gzip") {
    try {
      raw = gunzipSync(raw, { maxOutputLength: MAX_BACKUP_BYTES });
    } catch (err) {
      return { response: err instanceof RangeError ? tooBig() : bad("The upload isn't valid gzip.") };
    }
  }
  if (raw.byteLength > MAX_BACKUP_BYTES) return { response: tooBig() };
  let body: unknown;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    return { response: bad("The backup isn't valid JSON.") };
  }
  const envelope = restoreSchema.safeParse(body);
  if (!envelope.success) return { response: bad('Send { mode: "merge" | "replace", backup }.') };
  const parsed = parseBackup(envelope.data.backup);
  if (!parsed.ok) return { response: bad(parsed.error) };
  return { mode: envelope.data.mode, backup: parsed.backup };
}

const MINUTE = 60_000;
const OWNER = new RateLimiter([{ limit: 20, windowMs: 10 * MINUTE }]);
/** The public link: 30 pulls per IP and 12 per link an hour — plenty for a daily job or a new device, little for guessing. */
const PULL = { ip: new RateLimiter([{ limit: 30, windowMs: 60 * MINUTE }]), token: new RateLimiter([{ limit: 12, windowMs: 60 * MINUTE }]) };

const hash = (...parts: string[]) => createHash("sha256").update(["mixinkey-backup", ...parts].join("\u0000")).digest("base64url").slice(0, 24);

function tooMany(retryAfterMs: number): Response {
  return NextResponse.json(
    { error: "Too many backup requests. Try again in a little while.", retry_after_ms: retryAfterMs },
    { status: 429, headers: { ...NO_STORE, "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } }
  );
}

/** A 429 when the visitor has downloaded or restored too often, else null. */
export function limitOwner(clientId: string, action: string, now = Date.now()): Response | null {
  const decision = OWNER.take([hash(action, clientId)], now);
  return decision.ok ? null : tooMany(decision.retryAfterMs);
}

/** A 429 when this IP or this link has pulled too often, else null (checked before the token is looked up). */
export function limitPull(request: NextRequest, token: string, now = Date.now()): Response | null {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
  const decision = RateLimiter.takeAll(
    [
      [PULL.ip, [hash("ip", ip)]],
      [PULL.token, [hash("token", token)]],
    ],
    now
  );
  return decision.ok ? null : tooMany(decision.retryAfterMs);
}
