/**
 * Perplexity client for Dig research: one web-grounded search with a
 * structured JSON answer. Server only; reads `PERPLEXITY_API_KEY` (never
 * logged).
 *
 * Two transports, chosen by the model id in `PERPLEXITY_MODEL`:
 * - a bare Sonar id (`sonar-pro`, the default; `sonar`,
 *   `sonar-reasoning-pro`) → Chat Completions,
 *   `POST https://api.perplexity.ai/chat/completions`;
 * - a `provider/model` id (`perplexity/sonar`, `openai/…`) → the Agent API,
 *   `POST https://api.perplexity.ai/v1/agent` with the `web_search` tool.
 * Perplexity ended Sonar Chat Completions support on 2026-09-27 but still
 * serves sync calls by converting them to the Agent API; switching is an env
 * change. Both send the same `response_format` (`json_schema`).
 *
 * Failures are `PerplexityError`s with a code:
 * - `no_key`: no key set, or the key was rejected (401/403);
 * - `timeout`: no answer within `PERPLEXITY_TIMEOUT_MS` (default 50 s) or
 *   the network failed;
 * - `rate_limited`: 429 after two retries (waits for `Retry-After`, else
 *   ~1 s then ~2 s with jitter, at most 8 s at once), or while Perplexity is
 *   cooling down after one — then no request is sent at all (`providerFetch`,
 *   `lib/http/backoff.ts`; Dig research and Festival Match share it);
 * - `bad_response`: any other HTTP error (5xx retried once), or an answer
 *   that isn't the JSON asked for.
 *
 * Used by the research worker (`lib/dig/research.ts`). Key exports:
 * `searchPerplexity`, `PerplexityError`, `perplexityModel`,
 * `hasPerplexityKey`, `perplexityApi`, `DEFAULT_PERPLEXITY_MODEL`.
 */
import { isCircuitResponse, providerFetch } from "@/lib/http/backoff";

export const DEFAULT_PERPLEXITY_MODEL = "sonar-pro";
const BASE_URL = "https://api.perplexity.ai";
const DEFAULT_TIMEOUT_MS = 50_000;

export type PerplexityErrorCode = "no_key" | "timeout" | "rate_limited" | "bad_response";

export class PerplexityError extends Error {
  constructor(
    readonly code: PerplexityErrorCode,
    message: string,
    readonly status?: number,
    /** Whether a request went out to Perplexity (false: no key, or refused locally by an open circuit). */
    readonly sent = true
  ) {
    super(message);
    this.name = "PerplexityError";
  }
}

export function hasPerplexityKey(): boolean {
  return Boolean(process.env.PERPLEXITY_API_KEY?.trim());
}

export function perplexityModel(): string {
  return process.env.PERPLEXITY_MODEL?.trim() || DEFAULT_PERPLEXITY_MODEL;
}

/** `agent` for `provider/model` ids, else `chat`. */
export function perplexityApi(model = perplexityModel()): "chat" | "agent" {
  return model.includes("/") ? "agent" : "chat";
}

function timeoutMs(): number {
  const value = Number.parseInt(process.env.PERPLEXITY_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TIMEOUT_MS;
}

export interface PerplexitySearch {
  system: string;
  user: string;
  /** JSON schema the answer must follow. */
  schema: Record<string, unknown>;
  /** 1–64 characters. */
  schemaName: string;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface PerplexityAnswer {
  /** The parsed JSON answer. */
  data: unknown;
  /** Pages the search used. */
  citations: string[];
  model: string;
  api: "chat" | "agent";
  ms: number;
}

function requestBody(search: PerplexitySearch, model: string, api: "chat" | "agent") {
  const responseFormat = { type: "json_schema", json_schema: { name: search.schemaName, schema: search.schema } };
  const maxTokens = search.maxTokens ?? 8000;
  if (api === "chat") {
    return {
      model,
      messages: [
        { role: "system", content: search.system },
        { role: "user", content: search.user },
      ],
      response_format: responseFormat,
      max_tokens: maxTokens,
    };
  }
  return {
    model,
    instructions: search.system,
    input: search.user,
    tools: [{ type: "web_search" }],
    max_steps: 3,
    response_format: responseFormat,
    max_output_tokens: maxTokens,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
const urlsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap((r) => (isRecord(r) && typeof r.url === "string" ? [r.url] : [])) : [];

/** The answer text and cited URLs from either API's response. */
function readResponse(body: unknown, api: "chat" | "agent"): { text: string; citations: string[] } {
  if (!isRecord(body)) return { text: "", citations: [] };
  if (api === "chat") {
    const choice = Array.isArray(body.choices) ? body.choices[0] : undefined;
    const content = isRecord(choice) && isRecord(choice.message) ? choice.message.content : undefined;
    return {
      text: typeof content === "string" ? content : "",
      citations: [...new Set([...strings(body.citations), ...urlsOf(body.search_results)])],
    };
  }
  const output = Array.isArray(body.output) ? body.output.filter(isRecord) : [];
  const parts = output
    .filter((item) => item.type === "message")
    .flatMap((item) => (Array.isArray(item.content) ? item.content.filter(isRecord) : []));
  const text = parts.map((part) => (typeof part.text === "string" ? part.text : "")).join("");
  const citations = [
    ...output.filter((item) => item.type === "search_results").flatMap((item) => urlsOf(item.results)),
    ...parts.flatMap((part) => urlsOf(part.annotations)),
  ];
  return { text, citations: [...new Set(citations)] };
}

/** JSON from the answer text: tolerates a reasoning model's <think> block and ``` fences. */
function parseJson(text: string): unknown {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("not JSON");
  }
}

/** The error for a request or a body that didn't arrive: past the deadline, or a network error. */
const timedOut = (deadline: AbortSignal) =>
  new PerplexityError("timeout", `Perplexity ${deadline.aborted ? `no answer within ${Math.round(timeoutMs() / 1000)} s` : "network error"}`);

/** One structured search. Throws `PerplexityError`. */
export async function searchPerplexity(search: PerplexitySearch): Promise<PerplexityAnswer> {
  const key = process.env.PERPLEXITY_API_KEY?.trim();
  if (!key) throw new PerplexityError("no_key", "PERPLEXITY_API_KEY is not set", undefined, false);
  const model = perplexityModel();
  const api = perplexityApi(model);
  const url = `${BASE_URL}${api === "chat" ? "/chat/completions" : "/v1/agent"}`;
  const started = Date.now();
  const deadline = AbortSignal.timeout(timeoutMs());
  const signal = search.signal ? AbortSignal.any([search.signal, deadline]) : deadline;
  const body = JSON.stringify(requestBody(search, model, api));

  let response: Response;
  try {
    // Retries 429 twice and 5xx once (`PROVIDER_BACKOFF.perplexity`), all inside the deadline.
    response = await providerFetch("perplexity", url, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body,
      signal,
      cache: "no-store",
    });
  } catch (err) {
    if (search.signal?.aborted) throw err;
    throw timedOut(deadline);
  }

  if (response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch (err) {
      // A body that isn't JSON is a bad answer; one cut off (the caller's abort, the deadline, a dropped connection) isn't.
      if (search.signal?.aborted) throw err;
      if (!(err instanceof SyntaxError)) throw timedOut(deadline);
    }
    const { text, citations } = readResponse(payload, api);
    try {
      const data = parseJson(text);
      console.log("[perplexity] Answer:", { model, api, ms: Date.now() - started, citations: citations.length });
      return { data, citations, model, api, ms: Date.now() - started };
    } catch {
      throw new PerplexityError("bad_response", "Perplexity's answer wasn't the JSON asked for", response.status);
    }
  }

  const status = response.status;
  await response.body?.cancel().catch(() => undefined);
  if (isCircuitResponse(response)) throw new PerplexityError("rate_limited", "Perplexity is cooling down after a 429", status, false);
  console.warn("[perplexity] Request failed:", { model, api, status });
  if (status === 401 || status === 403) throw new PerplexityError("no_key", "Perplexity rejected the API key", status);
  throw status === 429
    ? new PerplexityError("rate_limited", "Perplexity is rate limiting research", status)
    : new PerplexityError("bad_response", `Perplexity answered ${status}`, status);
}
