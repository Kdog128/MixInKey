import { createHash, timingSafeEqual } from "node:crypto";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { int } from "@/lib/recs/ai/config";
import { hashKey, takeDailyRun } from "@/lib/recs/ai/usage";
import { registerRecsTools } from "@/lib/recs/mcp-server";
import { getProviders } from "@/lib/recs/providers";

/**
 * MixInKey's MCP server: read-only recommendation tools for Claude apps and
 * any MCP client (`docs/MCP.md`). Streamable HTTP, stateless. Requests need
 * `Authorization: Bearer $MCP_TOKEN`; each token gets `MCP_RATE_PER_MINUTE`
 * calls a minute per instance and `MCP_DAILY_CAP` a day.
 */

export const maxDuration = 60;

const mcp = createMcpHandler((server) => registerRecsTools(server, getProviders()), {
  serverInfo: { name: "mixinkey", version: "1.0.0" },
  instructions:
    "MixInKey helps DJs pick tracks that mix harmonically. Use recommend_next_tracks for picks out of a track; the other tools look up tracks, BPM/key, compatibility and where tracks are played together.",
});

const sha = (value: string) => createHash("sha256").update(value).digest();

function verifyToken(_request: Request, bearer?: string): AuthInfo | undefined {
  const expected = process.env.MCP_TOKEN?.trim();
  if (!expected || !bearer || !timingSafeEqual(sha(bearer), sha(expected))) return undefined;
  return { token: bearer, clientId: "mixinkey-token", scopes: [] };
}

const authed = withMcpAuth(mcp, verifyToken, { required: true });

const recent = new Map<string, number[]>();

/** Sliding one-minute window per token on this instance. */
function overMinuteLimit(key: string, limit: number, now = Date.now()): boolean {
  const calls = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (calls.length >= limit) {
    recent.set(key, calls);
    return true;
  }
  recent.set(key, [...calls, now]);
  return false;
}

const rpcError = (status: number, message: string, headers?: HeadersInit) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers });

async function handler(request: Request): Promise<Response> {
  if (!process.env.MCP_TOKEN?.trim()) return rpcError(503, "MixInKey's MCP server isn't switched on here (MCP_TOKEN is not set).");
  const header = request.headers.get("authorization");
  const bearer = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const verified = bearer ? verifyToken(request, bearer) : undefined;
  // `authed` reads only the first word after "Bearer", so a header that fails this check
  // (e.g. "Bearer <token> extra") must stop here, or it would skip the limits below.
  if (header && !verified) {
    return rpcError(401, "Invalid bearer token.", { "WWW-Authenticate": 'Bearer error="invalid_token"' });
  }
  if (verified) {
    const key = `mcp:${hashKey(verified.token)}`;
    if (overMinuteLimit(key, int(process.env.MCP_RATE_PER_MINUTE, 60))) {
      return rpcError(429, "Rate limit exceeded. Try again in a minute.", { "Retry-After": "60" });
    }
    if (request.method === "POST" && !(await takeDailyRun(key, int(process.env.MCP_DAILY_CAP, 1000)))) {
      return rpcError(429, "Daily limit reached. Try again tomorrow.", { "Retry-After": "3600" });
    }
  }
  return authed(request);
}

export { handler as GET, handler as POST, handler as DELETE };
