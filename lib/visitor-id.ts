/**
 * The anonymous visitor id (`client_id`) that scopes history, setlists,
 * favorites and every Phase 1+ table: a UUID kept in localStorage
 * (`dj-companion-client-id`) and sent as `x-client-id`.
 *
 * Browser: `getVisitorClientId`, `peekVisitorClientId` (without making one),
 * `setVisitorClientId` (accounts switch it),
 * `visitorRequestHeaders`, `visitorFetch` (adds the header, and fires
 * `ACCOUNT_REQUIRED_EVENT` once per page when an API refuses an account's
 * claimed id). Server: `readVisitorClientId` parses the id from the header,
 * `?client_id=` or a legacy body field — routes call it through
 * `readVisitor` (`lib/account/visitor.ts`), which binds claimed ids to their
 * account. `isMissingClientIdColumnError` spots the pre-migration schema.
 */
export const VISITOR_ID_STORAGE_KEY = "dj-companion-client-id";
export const VISITOR_ID_HEADER = "x-client-id";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let memoryVisitorId: string | null = null;

export function parseVisitorClientId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export function isMissingClientIdColumnError(message: string | undefined): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes("client_id") && lower.includes("does not exist");
}

export function readVisitorClientId(
  request: {
    headers: { get(name: string): string | null };
    nextUrl?: { searchParams: { get(name: string): string | null } };
  },
  bodyClientId?: unknown
): string | null {
  return (
    parseVisitorClientId(request.headers.get(VISITOR_ID_HEADER)) ??
    parseVisitorClientId(request.nextUrl?.searchParams.get("client_id")) ??
    parseVisitorClientId(bodyClientId)
  );
}

function createVisitorId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

let loggedVisitorId = false;

/** Browser-only. Persists in localStorage; falls back to a session memory id. */
export function getVisitorClientId(): string {
  if (memoryVisitorId) {
    logVisitorId(memoryVisitorId);
    return memoryVisitorId;
  }

  if (typeof window === "undefined") {
    return "";
  }

  try {
    const existing = parseVisitorClientId(localStorage.getItem(VISITOR_ID_STORAGE_KEY));
    if (existing) {
      memoryVisitorId = existing;
      logVisitorId(existing);
      return existing;
    }

    const id = createVisitorId();
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, id);
    memoryVisitorId = id;
    logVisitorId(id);
    return id;
  } catch {
    if (!memoryVisitorId) memoryVisitorId = createVisitorId();
    logVisitorId(memoryVisitorId);
    return memoryVisitorId;
  }
}

/** Browser-only. This browser's visitor id if it has one already, else null (makes none). */
export function peekVisitorClientId(): string | null {
  if (memoryVisitorId) return memoryVisitorId;
  if (typeof window === "undefined") return null;
  try {
    return parseVisitorClientId(localStorage.getItem(VISITOR_ID_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * Browser-only. Points this browser at another visitor id — an account's
 * canonical id after sign-in, or a fresh guest id (`null`) after sign-out —
 * and answers the id it used before. Callers reload so every module reads it.
 */
export function setVisitorClientId(next: string | null): string {
  const previous = getVisitorClientId();
  const id = parseVisitorClientId(next) ?? createVisitorId();
  memoryVisitorId = id;
  try {
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, id);
  } catch {
    // Storage blocked: this tab keeps the id in memory.
  }
  return previous;
}

function logVisitorId(id: string): void {
  if (loggedVisitorId || typeof window === "undefined") return;
  loggedVisitorId = true;
  console.info(`[mixinkey] visitor client_id ${id}`);
}

export function visitorRequestHeaders(init?: HeadersInit): Headers {
  const headers = new Headers(init);
  const clientId = getVisitorClientId();
  if (clientId) headers.set(VISITOR_ID_HEADER, clientId);
  return headers;
}

/**
 * Fired on `window`, once per page, when an API answers that this browser's
 * visitor id belongs to an account it isn't signed in to (401 `{ code:
 * "account_required" }`, `lib/account/visitor.ts`).
 */
export const ACCOUNT_REQUIRED_EVENT = "mixinkey:account-required";
let announcedAccountRequired = false;

function announceAccountRequired(res: Response): void {
  if (res.status !== 401 || announcedAccountRequired || typeof window === "undefined") return;
  res
    .clone()
    .json()
    .then((body: { code?: unknown } | null) => {
      if (body?.code !== "account_required" || announcedAccountRequired) return;
      announcedAccountRequired = true;
      window.dispatchEvent(new Event(ACCOUNT_REQUIRED_EVENT));
    })
    .catch(() => {});
}

export async function visitorFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, {
    ...init,
    headers: visitorRequestHeaders(init?.headers),
  });
  announceAccountRequired(res);
  return res;
}
