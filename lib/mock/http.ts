/**
 * The mock provider contract and response helpers shared by `lib/mock/providers/*`
 * and the fetch interceptor (`lib/mock/fetch.ts`).
 *
 * Key exports: `MockProvider`, `MockRequest`, `json`, `text`, `bytes`, `statusText`.
 */
import type { MockFailureMode } from "@/lib/mock/env";

export interface MockRequest {
  url: URL;
  method: string;
  headers: Headers;
  /** Request body as text (null for GET/HEAD). */
  body: string | null;
}

/** One external API answered with fixtures. Register it in `lib/mock/providers/index.ts`. */
export interface MockProvider {
  /** Name used by `MOCK_FAIL` and in logs. */
  name: string;
  /** Hostnames this provider answers (exact match). */
  hosts: readonly string[];
  /** Typical real-world latency in ms, scaled by `MOCK_LATENCY`. */
  latencyMs: number;
  /** What `MOCK_FAIL=<name>` without a mode does: an HTTP status or `timeout`. */
  failure: MockFailureMode;
  /** The response the real API would give. */
  handle(req: MockRequest): Response | Promise<Response>;
  /** The provider's own error body for a forced HTTP failure. */
  error(status: number): Response;
}

const STATUS_TEXT: Record<number, string> = {
  200: "OK",
  206: "Partial Content",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  416: "Range Not Satisfiable",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

export function statusText(status: number): string {
  return STATUS_TEXT[status] ?? "Error";
}

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const merged = new Headers(headers);
  merged.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, statusText: statusText(status), headers: merged });
}

export function text(body: string, status: number, contentType = "text/plain; charset=utf-8"): Response {
  return new Response(body, {
    status,
    statusText: statusText(status),
    headers: { "content-type": contentType },
  });
}

export function bytes(data: Uint8Array, contentType: string, headers?: HeadersInit): Response {
  const merged = new Headers(headers);
  merged.set("content-type", contentType);
  merged.set("content-length", String(data.byteLength));
  return new Response(new Uint8Array(data), { status: 200, statusText: "OK", headers: merged });
}
