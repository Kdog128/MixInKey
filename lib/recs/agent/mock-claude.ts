/**
 * Scripted Claude for `MOCK_APIS=1` and tests: a `fetch` for the Anthropic
 * SDK client that answers `POST /v1/messages` the way the agent would, by
 * reading the tool results already in the conversation. The real SDK tool
 * runner, the real tools and the real pick verification all run.
 *
 * Script: gather (DJ sets + playlists + Last.fm + cache) → search candidates,
 * plus one track that doesn't exist → BPM/key → compatibility → submit picks,
 * plus one unverifiable id so the verification step has something to drop.
 */
import type { BetaContentBlock, BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { primaryArtist } from "@/lib/recs/normalize";

export const MOCK_CLAUDE_BASE_URL = "https://mock-claude.mixinkey.invalid";
/** A pick no tool ever returned; verification must drop it. */
export const MOCK_UNVERIFIED_ID = "mock-ai-white-label";
/** A candidate that doesn't exist on (mock) Spotify. */
export const MOCK_HALLUCINATION = { title: "Midnight Ferry", artist: "Kilo Harbor" };

type Json = Record<string, unknown>;
interface Seed {
  spotify_id: string;
  name: string;
  artist: string;
  camelot: string;
  bpm: number;
}
interface Request {
  seeds: Seed[];
  count: number;
  exclude?: string[];
}
interface WireBlock {
  type: string;
  id?: string;
  name?: string;
  tool_use_id?: string;
  content?: unknown;
}

function parseResult(content: unknown): Json {
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((c) => c?.text ?? "").join("") : "";
  try {
    return JSON.parse(text) as Json;
  } catch {
    return {};
  }
}

let counter = 0;

function message(model: string, content: BetaContentBlock[], stop: "tool_use" | "end_turn", turn: number): BetaMessage {
  return {
    id: `msg_mock_${++counter}`,
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 1400 * turn, output_tokens: 180 },
  } as unknown as BetaMessage;
}

const text = (t: string) => ({ type: "text", text: t, citations: null }) as unknown as BetaContentBlock;
const tool = (name: string, input: Json) =>
  ({ type: "tool_use", id: `toolu_mock_${++counter}`, name, input }) as unknown as BetaContentBlock;

export function mockClaudeReply(body: { model: string; messages: Array<{ role: string; content: string | WireBlock[] }> }): BetaMessage {
  const first = body.messages[0]?.content;
  const request = JSON.parse(String(first).match(/<request>([\s\S]*)<\/request>/)?.[1] ?? "{}") as Request;
  const seed = request.seeds.at(-1)!;
  const lead = primaryArtist(seed.artist);
  const blocked = new Set([...request.seeds.map((s) => s.spotify_id), ...(request.exclude ?? [])]);

  const names = new Map<string, string>();
  const results: Record<string, Json> = {};
  for (const m of body.messages) {
    if (typeof m.content === "string") continue;
    for (const block of m.content) {
      if (block.type === "tool_use" && block.id && block.name) names.set(block.id, block.name);
      if (block.type === "tool_result") results[names.get(block.tool_use_id ?? "") ?? "?"] = parseResult(block.content);
    }
  }
  const turn = body.messages.filter((m) => m.role === "assistant").length + 1;
  const reply = (content: BetaContentBlock[], stop: "tool_use" | "end_turn" = "tool_use") =>
    message(body.model, content, stop, turn);

  if (results.submit_picks) return reply([text("Done.")], "end_turn");

  if (!results.playlist_cooccurrence) {
    return reply([
      text(`Looking at what DJs play around “${seed.name}”.`),
      tool("dj_sets", { title: seed.name, artist: lead }),
      tool("playlist_cooccurrence", { title: seed.name, artist: lead }),
      tool("lastfm_similar", { title: seed.name, artist: lead }),
      tool("cache_pool", { camelot: seed.camelot, bpm: seed.bpm, limit: 5, exclude_spotify_ids: [...blocked] }),
    ]);
  }

  const sets = (results.dj_sets?.tracks ?? []) as Array<{ title: string; artist: string; strength: number; sets: Array<{ title: string }> }>;
  const cooc = (results.playlist_cooccurrence.tracks ?? []) as Array<{ title: string; artist: string; playlists: number }>;
  const lastfm = (results.lastfm_similar.similar_tracks ?? []) as Array<{ name: string; artist: string }>;
  const cache = (results.cache_pool?.tracks ?? []) as Array<{ spotify_id: string; name: string; bpm: number; camelot: string }>;

  if (!results.search_tracks) {
    const candidates = [
      ...sets.slice(0, 3).map((t) => ({ title: t.title, artist: t.artist })),
      ...cooc.slice(0, 3).map((t) => ({ title: t.title, artist: t.artist })),
      ...lastfm.slice(0, 1).map((t) => ({ title: t.name, artist: t.artist })),
      MOCK_HALLUCINATION,
    ].slice(0, 8);
    return reply([text("Checking which of these are on Spotify."), tool("search_tracks", { tracks: candidates })]);
  }

  const found = ((results.search_tracks.results ?? []) as Array<{ found: boolean; track?: { spotify_id: string; name: string } }>)
    .flatMap((r) => (r.found && r.track && !blocked.has(r.track.spotify_id) ? [r.track] : []));

  if (!results.get_bpm_key) {
    return reply([tool("get_bpm_key", { spotify_ids: found.slice(0, 8).map((t) => t.spotify_id) })]);
  }

  const analysed = ((results.get_bpm_key.results ?? []) as Array<{ spotify_id: string; bpm: number | null; camelot: string | null }>)
    .filter((r) => r.bpm != null && r.camelot);

  if (!results.check_compatibility) {
    const candidates = [
      ...analysed.map((r) => ({ spotify_id: r.spotify_id, camelot: r.camelot!, bpm: r.bpm! })),
      ...cache.map((t) => ({ spotify_id: t.spotify_id, camelot: t.camelot, bpm: t.bpm })),
    ].slice(0, 12);
    return reply([tool("check_compatibility", { from: { camelot: seed.camelot, bpm: seed.bpm }, candidates })]);
  }

  const titles = new Map([...found.map((t) => [t.spotify_id, t.name] as const), ...cache.map((t) => [t.spotify_id, t.name] as const)]);
  const playlistsFor = (id: string) => cooc.find((t) => t.title === titles.get(id))?.playlists ?? 0;
  const setFor = (id: string) => sets.find((t) => titles.get(id)?.startsWith(t.title));
  const compatible = ((results.check_compatibility.results ?? []) as Array<{
    spotify_id?: string;
    compatible: boolean;
    key_relation: string;
    key_score: number;
    bpm: number;
  }>)
    .filter((r) => r.compatible && r.spotify_id && !blocked.has(r.spotify_id))
    .sort(
      (a, b) =>
        (setFor(b.spotify_id!)?.strength ?? 0) - (setFor(a.spotify_id!)?.strength ?? 0) ||
        playlistsFor(b.spotify_id!) - playlistsFor(a.spotify_id!) ||
        b.key_score - a.key_score
    );

  // A couple more than asked for, as Claude tends to: verification trims the list.
  const picks = [...new Map(compatible.map((r) => [r.spotify_id!, r])).values()].slice(0, request.count + 2).map((r, i) => {
    const shared = playlistsFor(r.spotify_id!);
    const set = setFor(r.spotify_id!);
    return {
      spotify_id: r.spotify_id!,
      reason: set?.sets[0]
        ? `DJs play it after “${seed.name}”, e.g. in ${set.sets[0].title}; ${r.key_relation.toLowerCase()}`
        : shared
          ? `In ${shared} playlist${shared === 1 ? "" : "s"} with “${seed.name}”; ${r.key_relation.toLowerCase()} at ${r.bpm} BPM`
          : `${r.key_relation} at ${r.bpm} BPM, already analysed in MixInKey`,
      confidence: Math.max(0.3, Math.round((0.9 - i * 0.1) * 100) / 100),
    };
  });
  picks.push({ spotify_id: MOCK_UNVERIFIED_ID, reason: "An unreleased white label that would work here", confidence: 0.4 });

  return reply([text("These all check out."), tool("submit_picks", { picks })]);
}

/** `fetch` for `new Anthropic({ fetch })` in mock mode. */
export async function mockClaudeFetch(_input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const body = JSON.parse(String(init?.body ?? "{}"));
  return Response.json(mockClaudeReply(body), { headers: { "request-id": "req_mock" } });
}
