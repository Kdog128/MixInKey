/**
 * MixInKey's recommendation tools as an MCP server, served at `/api/mcp`
 * (`app/api/mcp/route.ts`, setup in `docs/MCP.md`): the agent's read-only
 * tools (`agent/tools.ts`) plus `recommend_next_tracks`, which runs the What's
 * Next engine for a seed found by Spotify id or by title and artist. Every
 * tool runs on the live providers, or the fixtures under `MOCK_APIS=1`.
 */
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createTools, toolDescriptions, toolSchemas, type ToolName } from "@/lib/recs/agent/tools";
import { recommendNextTracks } from "@/lib/recs/next-track";
import type { RecsProviders } from "@/lib/recs/providers";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const failure = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

const recommendSchema = z
  .object({
    spotify_id: z.string().trim().min(1).max(64).optional().describe("Spotify track id of the track being mixed out of"),
    title: z.string().trim().min(1).max(200).optional().describe("Track title, when there's no Spotify id"),
    artist: z.string().trim().min(1).max(200).optional().describe("Artist, with title"),
    paired_with_spotify_id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional()
      .describe("The track played before it, never suggested back (nor songs mashed into it)"),
    count: z.number().int().min(1).max(10).optional().describe("How many picks (default 3)"),
  })
  .refine((input) => input.spotify_id || (input.title && input.artist), {
    message: "Give spotify_id, or title and artist",
  });

export function registerRecsTools(server: McpServer, providers: RecsProviders): void {
  const tools = createTools(providers);
  for (const name of Object.keys(toolSchemas) as ToolName[]) {
    const run = tools[name] as (args: unknown) => Promise<unknown>;
    server.registerTool(
      name,
      { description: toolDescriptions[name], inputSchema: toolSchemas[name], annotations: READ_ONLY },
      async (args: unknown) => json(await run(args))
    );
  }

  server.registerTool(
    "recommend_next_tracks",
    {
      title: "Recommend next tracks",
      description:
        "Tracks that mix well out of a track: verified on Spotify, with BPM and Camelot key, compatible with the seed, in its style, with a one-line reason and where each pick came from (DJ sets, Beatport charts, playlists, Last.fm, MixInKey's cache).",
      inputSchema: recommendSchema,
      annotations: READ_ONLY,
    },
    async ({ spotify_id, title, artist, paired_with_spotify_id, count = 3 }) => {
      const found = spotify_id ? null : await providers.searchTrack(title!, artist!);
      const id = spotify_id ?? found?.id;
      if (!id) return failure(`Couldn't find “${title}” by ${artist} on Spotify.`);
      const [meta, cached] = await Promise.all([
        found ? Promise.resolve(found) : providers.trackMetadata(id),
        providers.cachedAnalysis([id]),
      ]);
      if (!meta) return failure(`No Spotify track with id ${id}.`);
      const known = cached.get(id);
      const analysis = known?.camelot && known.bpm != null ? known : await providers.lookupAnalysis(id);
      if (!analysis.camelot || analysis.bpm == null) {
        return failure(`No BPM and key for “${meta.name}” yet, so nothing can be checked for compatibility.`);
      }
      const paired = paired_with_spotify_id ? await providers.trackMetadata(paired_with_spotify_id) : null;
      const outcome = await recommendNextTracks(
        {
          spotify_id: id,
          camelot: analysis.camelot.label,
          bpm: analysis.bpm,
          name: meta.name,
          artist: meta.artist,
          album: meta.album,
          release_date: meta.release_date,
        },
        {
          providers,
          count,
          pairedWith: paired_with_spotify_id ? { spotify_id: paired_with_spotify_id, ...paired } : null,
        }
      );
      return json({
        seed: { spotify_id: id, name: meta.name, artist: meta.artist, bpm: analysis.bpm, camelot: analysis.camelot.label },
        picks: outcome.tracks.map((t) => ({
          spotify_id: t.spotify_id,
          spotify_url: `https://open.spotify.com/track/${t.spotify_id}`,
          name: t.name,
          artist: t.artist,
          bpm: t.bpm,
          camelot: t.camelot,
          key_relation: t.compatibility.label,
          source: t.source,
          reason: t.reason,
          ...(t.label ? { label: t.label } : {}),
          ...(t.links ? { links: t.links } : {}),
        })),
        ...(outcome.empty ? { empty: outcome.empty.message } : {}),
        ...(outcome.notes.length > 0 ? { notes: outcome.notes } : {}),
      });
    }
  );
}
