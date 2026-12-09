/**
 * Seals small JSON values for httpOnly cookies: AES-256-GCM under a key
 * derived from a server secret, so the browser carries the value but can
 * neither read nor change it (a tampered or foreign cookie unseals to null).
 * Server only. Used by the Spotify session (`lib/spotify-session.ts`).
 * Key exports: `seal`, `unseal`.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const IV = 12;
const TAG = 16;
const key = (secret: string) => createHash("sha256").update(`mixinkey:sealed-cookie:v1:${secret}`).digest();

export function seal(value: unknown, secret: string): string {
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", key(secret), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal<T>(sealed: string | undefined, secret: string): T | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(secret), raw.subarray(0, IV));
    decipher.setAuthTag(raw.subarray(IV, IV + TAG));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(IV + TAG)), decipher.final()]).toString("utf8")) as T;
  } catch {
    return null;
  }
}
