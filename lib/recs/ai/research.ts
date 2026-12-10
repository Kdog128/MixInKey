/**
 * Low-volume web research with Claude: web search and web fetch restricted to
 * a few domains, with the findings handed back through a strictly-typed
 * `report` tool. Used to find DJ-set tracklists and Beatport charts/releases.
 *
 * Server tools only read public pages (no logins), each run is capped to a
 * few searches and fetches, and callers cache results for a week or more.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaToolRunnerParams } from "@anthropic-ai/sdk/lib/tools/BetaToolRunner";
import type { z } from "zod";
import { fallbackParams, type AiConfig } from "@/lib/recs/ai/config";

export interface ResearchRequest<T extends z.ZodType> {
  system: string;
  prompt: string;
  /** The report tool's input: what the caller wants back. */
  schema: T;
  reportDescription: string;
  allowedDomains: string[];
  maxSearches: number;
  maxFetches: number;
}

export interface ResearchResult<T> {
  report: T | null;
  tokens: { input: number; output: number };
  error?: string;
}

export async function runResearch<T extends z.ZodType>(
  client: Anthropic,
  config: AiConfig,
  request: ResearchRequest<T>
): Promise<ResearchResult<z.infer<T>>> {
  let report: z.infer<T> | null = null;
  const tokens = { input: 0, output: 0 };
  const reportTool = betaZodTool({
    name: "report",
    description: request.reportDescription,
    inputSchema: request.schema,
    run: async (input) => {
      report = input;
      return "Report received.";
    },
  });

  const params: BetaToolRunnerParams = {
    model: config.model,
    max_tokens: 16000,
    thread: false,
    max_iterations: 6,
    system: request.system,
    output_config: { effort: config.researchEffort },
    tools: [
      { type: "web_search_20260209", name: "web_search", max_uses: request.maxSearches, allowed_domains: request.allowedDomains },
      { type: "web_fetch_20260209", name: "web_fetch", max_uses: request.maxFetches, allowed_domains: request.allowedDomains },
      reportTool,
    ],
    messages: [{ role: "user", content: request.prompt }],
    ...fallbackParams(config),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.researchTimeoutMs);
  try {
    const runner = client.beta.messages.toolRunner({ ...params, stream: false }, { signal: controller.signal });
    for await (const reply of runner) {
      tokens.input += reply.usage.input_tokens;
      tokens.output += reply.usage.output_tokens;
      if (reply.stop_reason === "refusal") return { report: null, tokens, error: "refused" };
      if (reply.content.some((b) => b.type === "tool_use" && b.name === "report")) {
        await runner.generateToolResponse(controller.signal);
        // A report that fails the schema goes back to Claude as a tool error; it can correct it within max_iterations.
        if (report) break;
      }
    }
    return report ? { report, tokens } : { report: null, tokens, error: "no report" };
  } catch (err) {
    console.warn("[recs/research] Failed:", err);
    return { report: null, tokens, error: err instanceof Error ? err.name : "failed" };
  } finally {
    clearTimeout(timer);
  }
}
