/**
 * The Claude recommendation agent ("AI picks").
 *
 * Claude gets the seed track(s) and the set context, gathers candidates with
 * the MixInKey tools (`tools.ts`), verifies them, and submits a ranked list
 * with a one-line reason each. The server then re-checks every pick against
 * what the tools returned in this run (the track exists on Spotify and has a
 * BPM and key) and holds it to the engine's bar with `gradeTracks` (a real
 * release, not part of the pair, mixing from the last seed, matching its
 * style), scored with the request's energy direction and popularity like the
 * engine's picks. Claude can suggest; only tool-verified data reaches the UI.
 *
 * `agentRecommend` wraps a run with the cost guardrails (`guardrails.ts`):
 * a cached result per seed + context, then per-visitor and global daily caps.
 * Claude is called through the official Anthropic SDK, directly or via the
 * Vercel AI Gateway (`ai/config.ts`); `MOCK_APIS=1` swaps in scripted
 * responses (`mock-claude.ts`).
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaToolRunnerParams } from "@anthropic-ai/sdk/lib/tools/BetaToolRunner";
import { z } from "zod";
import { createClaudeClient, fallbackParams } from "@/lib/recs/ai/config";
import { hashKey } from "@/lib/recs/ai/usage";
import {
  agentConfig,
  PAUSED_MESSAGES,
  readCachedResult,
  reserveRun,
  writeCachedResult,
  type AgentConfig,
  type PausedReason,
} from "@/lib/recs/agent/guardrails";
import { MOCK_CLAUDE_BASE_URL, mockClaudeFetch } from "@/lib/recs/agent/mock-claude";
import { createTools, toolDescriptions, toolSchemas, type ToolLedger, type ToolName } from "@/lib/recs/agent/tools";
import { gradeTracks, type NextTrackPick, type PairedTrack } from "@/lib/recs/next-track";
import { trackKey } from "@/lib/recs/normalize";
import type { Defer, RecsProviders } from "@/lib/recs/providers";

export interface AgentSeed {
  spotify_id: string;
  name: string;
  artist: string;
  camelot: string;
  bpm: number;
}

export interface AgentContext {
  set_so_far?: Array<{ name: string; artist: string; camelot?: string; bpm?: number }>;
  /** Where the DJ wants the energy to go next. */
  energy?: "up" | "down" | "steady";
  /** 0 = deep cuts, 100 = big records. */
  popularity?: number;
  /** Genres or artists the DJ leans towards. */
  taste?: string[];
}

export interface AgentRequest {
  /** In play order; the last one is the track being mixed out of. */
  seeds: AgentSeed[];
  /** Track 1 of a comparison: never suggested, nor any song mashed into it. */
  paired_with?: PairedTrack | null;
  context?: AgentContext;
  count: number;
  exclude?: string[];
}

export interface AgentPick extends NextTrackPick {
  /** Claude's confidence, 0–1. */
  confidence: number;
}

export type AgentStatus = "ok" | "paused" | "timeout" | "error";

export interface AgentOutcome {
  status: AgentStatus;
  picks: AgentPick[];
  /** Picks Claude submitted that the tools or the quality bar didn't back up. */
  dropped: Array<{ spotify_id: string; why: string }>;
  tool_calls: number;
  tokens: { input: number; output: number };
  model: string | null;
  paused_reason?: PausedReason;
  message?: string;
  cached?: boolean;
}

const submitSchema = z.object({
  picks: z
    .array(
      z.object({
        spotify_id: z.string().min(1).max(64),
        reason: z.string().min(1).max(200).describe("One line, at most 100 characters, on why it fits"),
        confidence: z.number().min(0).max(1),
      })
    )
    .max(10)
    .describe("Best first"),
});
type SubmittedPick = z.infer<typeof submitSchema>["picks"][number];

/** Public sites web search may read: stores, charts and tracklists. */
const WEB_DOMAINS = ["beatport.com", "traxsource.com", "1001tracklists.com", "ra.co", "juno.co.uk", "djmag.com", "mixmag.net"];

const SYSTEM_PROMPT = `You pick tracks for a DJ to play next. Use the tools to find candidates and to verify them; nothing you remember counts as verified.

Gather candidates with dj_sets (strongest: what DJs actually played next to the seed), beatport_charts, playlist_cooccurrence, lastfm_similar and cache_pool, and web_search (if offered) for very new releases. For each track you want to suggest, confirm it exists with search_tracks, get its BPM and key with get_bpm_key, and confirm it mixes out of the last seed with check_compatibility. cache_pool tracks already have a verified BPM and key.

Only suggest real releases in the seed's style: no radio rips, stream uploads, DJ-mix cuts or "Mixed" versions, and prefer the original or extended mix. A track that only fits on key is not a pick.

Finish by calling submit_picks once, with up to the requested number of picks, best first. Each reason is one line of at most 100 characters that a DJ would find useful: who plays it next to the seed, or why it fits musically. Only tracks verified in this conversation are kept; anything else is discarded. Follow the energy direction and popularity preference in the request. Never suggest the seeds, the paired track, tracks already in the set, or excluded tracks.`;

export function userPrompt(request: AgentRequest): string {
  return `Pick ${request.count} tracks to play next.\n\n<request>\n${JSON.stringify(request, null, 2)}\n</request>`;
}

export function createAgentClient(config: Pick<AgentConfig, "provider">): Anthropic | null {
  if (config.provider === "mock") {
    return new Anthropic({
      apiKey: "mock",
      authToken: null,
      baseURL: MOCK_CLAUDE_BASE_URL,
      fetch: mockClaudeFetch as unknown as typeof fetch,
      maxRetries: 0,
    });
  }
  return createClaudeClient({ provider: config.provider });
}

/**
 * Keep only picks the tools backed up (found on Spotify, with a BPM and key),
 * then hold them to the engine's bar for the last seed, scored with the
 * request's energy direction and popularity as the engine scores its own.
 */
export async function verifyPicks(
  submitted: SubmittedPick[],
  ledger: ToolLedger,
  request: AgentRequest,
  providers: RecsProviders
): Promise<Pick<AgentOutcome, "picks" | "dropped">> {
  const seed = request.seeds.at(-1)!;
  const dropped: AgentOutcome["dropped"] = [];
  const confidence = new Map<string, number>();
  // The set so far comes as names (no Spotify ids), so it's matched by song.
  const inSet = new Set((request.context?.set_so_far ?? []).map((t) => trackKey(t.name, t.artist)));
  const found = submitted.flatMap((pick) => {
    const track = ledger.tracks.get(pick.spotify_id);
    const analysis = ledger.analyses.get(pick.spotify_id);
    if (!track) dropped.push({ spotify_id: pick.spotify_id, why: "not found on Spotify by the tools" });
    else if (inSet.has(trackKey(track.name, track.artist))) {
      dropped.push({ spotify_id: pick.spotify_id, why: "already in the set" });
      return [];
    } else if (!analysis) dropped.push({ spotify_id: pick.spotify_id, why: "no BPM and key from the tools" });
    if (!track || !analysis || confidence.has(pick.spotify_id)) return [];
    confidence.set(pick.spotify_id, pick.confidence);
    return [
      {
        track: {
          id: track.spotify_id,
          name: track.name,
          artist: track.artist,
          image: track.image,
          album: track.album,
          popularity: track.popularity,
          release_date: track.release_date,
        },
        analysis,
        reason: pick.reason.trim().slice(0, 140),
        weight: pick.confidence,
      },
    ];
  });

  const graded = await gradeTracks(seed, found, {
    providers,
    pairedWith: request.paired_with,
    exclude: [...request.seeds.slice(0, -1).map((s) => s.spotify_id), ...(request.exclude ?? [])],
    count: request.count,
    // Scored for the energy direction and popularity asked for, like the engine's picks it merges with.
    context: { energy: request.context?.energy, popularity: request.context?.popularity },
    source: "agent",
  });
  return {
    picks: graded.picks.map((pick) => ({ ...pick, confidence: confidence.get(pick.spotify_id) ?? 0 })),
    dropped: [...dropped, ...graded.dropped],
  };
}

/** One agent run, with no caps or cache. */
export async function runAgent(
  request: AgentRequest,
  {
    providers,
    config = agentConfig(),
    client = createAgentClient(config),
    defer,
  }: { providers: RecsProviders; config?: AgentConfig; client?: Anthropic | null; defer?: Defer }
): Promise<AgentOutcome> {
  const base = { picks: [], dropped: [], tool_calls: 0, tokens: { input: 0, output: 0 }, model: config.model };
  if (!client) return { ...base, status: "paused", paused_reason: "unavailable", message: PAUSED_MESSAGES.unavailable };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  // A tool stuck on a slow source must not outlive the run.
  const aborted = new Promise<never>((_, reject) =>
    controller.signal.addEventListener("abort", () => reject(new Anthropic.APIUserAbortError()), { once: true })
  );
  aborted.catch(() => {});
  const tools = createTools(providers, { defer });
  let toolCalls = 0;
  let submitted: SubmittedPick[] | null = null;

  const runnable = (Object.keys(toolSchemas) as ToolName[]).map((name) =>
    betaZodTool({
      name,
      description: toolDescriptions[name],
      inputSchema: toolSchemas[name],
      run: async (input) => {
        if (++toolCalls > config.maxToolCalls) {
          return "Tool budget used up. Call submit_picks now with the tracks you've already verified.";
        }
        try {
          const run = tools[name] as (args: typeof input) => Promise<unknown>;
          return JSON.stringify(await Promise.race([run(input), aborted]));
        } catch (err) {
          if (controller.signal.aborted) throw err;
          return JSON.stringify({ error: err instanceof Error ? err.message : "Tool failed" });
        }
      },
    })
  );
  const submit = betaZodTool({
    name: "submit_picks",
    description: "Submit your final ranked picks. Call once, at the end.",
    inputSchema: submitSchema,
    run: async ({ picks }) => {
      submitted = picks;
      return `Received ${picks.length} picks.`;
    },
  });

  const params: BetaToolRunnerParams = {
    model: config.model,
    max_tokens: 16000,
    thread: false,
    max_iterations: config.maxIterations,
    system: SYSTEM_PROMPT,
    output_config: { effort: config.effort },
    tools: [
      ...runnable,
      submit,
      ...(config.webSearch
        ? [{ type: "web_search_20260209" as const, name: "web_search" as const, max_uses: 2, allowed_domains: WEB_DOMAINS }]
        : []),
    ],
    messages: [{ role: "user", content: userPrompt(request) }],
    ...(config.provider === "mock" ? {} : fallbackParams({ provider: config.provider, fallbacks: config.fallbacks })),
  };

  const tokens = { input: 0, output: 0 };
  let status: AgentStatus = "ok";
  let message: string | undefined;
  const timeoutMessage = `AI picks took longer than ${Math.round(config.timeoutMs / 1000)} s.`;

  try {
    const runner = client.beta.messages.toolRunner({ ...params, stream: false }, { signal: controller.signal });
    for await (const reply of runner) {
      tokens.input += reply.usage.input_tokens;
      tokens.output += reply.usage.output_tokens;
      if (reply.stop_reason === "refusal") {
        status = "error";
        message = "Claude declined this request.";
        break;
      }
      if (reply.content.some((b) => b.type === "tool_use" && b.name === "submit_picks")) {
        // Run submit_picks (and any other calls in this reply) without a wasted follow-up turn.
        await runner.generateToolResponse(controller.signal);
        // A submission that failed validation goes back to Claude as a tool error to correct.
        if (submitted) break;
      }
    }
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError) {
      status = "timeout";
      message = timeoutMessage;
    } else {
      status = "error";
      message = err instanceof Anthropic.APIError ? `Claude API error ${err.status ?? ""}`.trim() : "AI picks failed.";
      console.warn("[recs/agent] Run failed:", err);
    }
  }

  const outcome = { ...base, tool_calls: toolCalls, tokens };
  try {
    if (!submitted) {
      return { ...outcome, status: status === "ok" ? "error" : status, message: message ?? "Claude didn't submit any picks." };
    }
    // Verification runs under the same deadline, so a stalled lookup can't hold the request open.
    const verified = await Promise.race([verifyPicks(submitted, tools.ledger, request, providers), aborted]);
    return {
      ...outcome,
      ...verified,
      status,
      ...(message ? { message } : verified.picks.length === 0 ? { message: "None of the AI’s suggestions passed MixInKey’s checks." } : {}),
    };
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError) return { ...outcome, status: "timeout", message: timeoutMessage };
    console.warn("[recs/agent] Verification failed:", err);
    return { ...outcome, status: "error", message: "AI picks couldn’t be checked. Try again." };
  } finally {
    clearTimeout(timer);
  }
}

/** Cache key for a seed + context: same request, same model → same answer for a day. */
export function agentCacheKey(request: AgentRequest, model: string): string {
  const normalized = {
    model,
    seeds: request.seeds.map((s) => [s.spotify_id, s.camelot, s.bpm]),
    // Grading blocks the songs in the paired track by its name, artist and album, so they change the answer.
    paired: request.paired_with
      ? [request.paired_with.spotify_id, request.paired_with.name || null, request.paired_with.artist || null, request.paired_with.album || null]
      : null,
    context: request.context ?? {},
    count: request.count,
    exclude: [...(request.exclude ?? [])].sort(),
  };
  return `agent:v1:${hashKey(JSON.stringify(normalized))}`;
}

/** Cached AI picks for this request, without spending a run. */
export async function cachedAgentPicks(request: AgentRequest, config = agentConfig()): Promise<AgentOutcome | null> {
  const cached = await readCachedResult<AgentOutcome>(agentCacheKey(request, config.model), config.cacheTtlMs);
  return cached ? { ...cached, cached: true } : null;
}

/** An agent run behind the guardrails: cache, then daily caps, then the run. */
export async function agentRecommend(
  request: AgentRequest,
  {
    visitorKey,
    providers,
    config = agentConfig(),
    client,
    defer,
  }: { visitorKey: string; providers: RecsProviders; config?: AgentConfig; client?: Anthropic | null; defer?: Defer }
): Promise<AgentOutcome> {
  const cached = await cachedAgentPicks(request, config);
  if (cached) return cached;

  const paused = await reserveRun(hashKey(visitorKey), config);
  if (paused) {
    return {
      status: "paused",
      paused_reason: paused,
      message: PAUSED_MESSAGES[paused],
      picks: [],
      dropped: [],
      tool_calls: 0,
      tokens: { input: 0, output: 0 },
      model: config.model,
    };
  }

  const outcome = await runAgent(request, {
    providers,
    config,
    client: client === undefined ? createAgentClient(config) : client,
    defer,
  });
  if (outcome.status === "ok" && outcome.picks.length > 0) {
    await writeCachedResult(agentCacheKey(request, config.model), outcome, config.cacheTtlMs);
  }
  return outcome;
}
