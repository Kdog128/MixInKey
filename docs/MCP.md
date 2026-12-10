# MixInKey MCP server

MixInKey's recommendation tools are available as an MCP server, so Claude apps and any other MCP client can use them. For example: "find me 3 tracks that mix out of DON'T BELIEVE IT."

- **URL:** `https://mixinkey.vercel.app/api/mcp`. Locally it's `http://localhost:3000/api/mcp`.
- **Transport:** Streamable HTTP, stateless. It serves MCP spec 2026-07-28 clients and 2025-era clients from the same endpoint. There's no SSE endpoint and no Redis.
- **Auth:** `Authorization: Bearer <MCP_TOKEN>`: one space, then the token and nothing after it. Any other `Authorization` header gets a 401. Every tool is read-only.
- **Code:**
  - `app/api/mcp/route.ts`: auth and rate limits, using `mcp-handler` 2.x on MCP TypeScript SDK v2 (`@modelcontextprotocol/server`).
  - `lib/recs/mcp-server.ts`: the tools.

## Switch it on

Set these on the server (Vercel → Settings → Environment Variables):

| Variable | Default | What it does |
| --- | --- | --- |
| `MCP_TOKEN` | not set | The bearer token clients send. Use a long random string, e.g. `openssl rand -hex 32`. While it isn't set, `/api/mcp` answers 503 and does nothing. |
| `MCP_RATE_PER_MINUTE` | 60 | Calls per minute per token, counted per server instance. |
| `MCP_DAILY_CAP` | 1000 | Calls per day per token. The count is shared across instances once the `recs_ai_usage` migration is applied; until then it's per instance. |

The tools use the same Spotify, Last.fm, playlist, DJ-set and Beatport sources as the app. They also share the app's Spotify rate guard (`SPOTIFY_RECS_BUDGET`), so MCP traffic can't push the site into 429s. No MCP tool calls Claude, so MCP use costs nothing in AI fees.

Treat the token like a password: anyone who has it can use the tools until you change `MCP_TOKEN`. With one shared token every client looks the same. Per-user identity would need OAuth; see "Limits" below.

## Tools

| Tool | Input | Returns |
| --- | --- | --- |
| `recommend_next_tracks` | `spotify_id`, or `title` + `artist`; optional `paired_with_spotify_id`, `count` (1–10, default 3) | The seed (BPM, Camelot key) and up to `count` picks. Each pick has its Spotify link, BPM, key, key relation, `source` (sets, beatport_chart, own_playlists, playlists, lastfm_track, lastfm_artist, cache), a one-line `reason`, and the label and links where known. Every pick passes the same checks as What's Next: on Spotify, a real release, mixes from the seed, in its style. |
| `search_tracks` | up to 8 `{title, artist}` | Spotify id, exact title, artists, album and release date, or `found: false` |
| `get_bpm_key` | up to 8 Spotify ids | BPM and Camelot key from MixInKey's cache and BPM/key providers (`null` if unknown) |
| `check_compatibility` | `from: {camelot, bpm}`, up to 12 candidates | Key relation, key score, tempo gap (half/double time counts) and a compatible yes/no |
| `lastfm_similar` | `title`, `artist` | Last.fm similar tracks and similar artists |
| `playlist_cooccurrence` | `title`, `artist` | Tracks placed near it in user-made public playlists, strongest first |
| `dj_sets` | `title`, `artist` | Tracks DJs played right after, right before or near it in public tracklists, with the sets and links |
| `beatport_charts` | `title`, `artist` | Tracks on the same Beatport DJ or genre charts, plus its Beatport release |
| `cache_pool` | `camelot`, `bpm` | Tracks MixInKey has already analysed that mix from that key and tempo |

## Connect a client

In each example below, replace `$MIXINKEY_MCP_TOKEN` with your token, or keep it in an environment variable of that name.

### Claude Code

```bash
claude mcp add --transport http mixinkey https://mixinkey.vercel.app/api/mcp \
  --header "Authorization: Bearer $MIXINKEY_MCP_TOKEN"
```

To share it with a project, use `.mcp.json`. `${VAR}` is expanded from your environment, except for well-known credential names such as `ANTHROPIC_API_KEY` or `NPM_TOKEN`, which expand to empty. Use your own name, such as `MIXINKEY_MCP_TOKEN`.

```json
{
  "mcpServers": {
    "mixinkey": {
      "type": "http",
      "url": "https://mixinkey.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer ${MIXINKEY_MCP_TOKEN}" }
    }
  }
}
```

### Claude.ai, Claude Desktop and Claude mobile (custom connector)

1. Open **Customize → Connectors → Add custom connector**.
2. For the URL, enter `https://mixinkey.vercel.app/api/mcp`.
3. Choose **API key**, set "Send as" to **Authorization: Bearer**, and paste the token on its own. Alternatively, choose **No sign-in** and add a request header `authorization` with the value `Bearer <token>`.

The connector syncs to Claude Desktop and mobile on the same account. Calls come from Anthropic's servers, so the endpoint must be public, which Vercel is. Headers can't be edited later: to change the token, remove the connector and add it again.

### Claude Desktop with a local config file

`claude_desktop_config.json` only starts local (stdio) servers, so bridge to the remote server with `mcp-remote`:

```json
{
  "mcpServers": {
    "mixinkey": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mixinkey.vercel.app/api/mcp", "--header", "Authorization:${AUTH_HEADER}", "--no-oauth"],
      "env": { "AUTH_HEADER": "Bearer <token>" }
    }
  }
}
```

Keep `Authorization:${AUTH_HEADER}` without spaces. `--no-oauth` stops a wrong token from opening a browser sign-in.

### Cursor

In `~/.cursor/mcp.json` or `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "mixinkey": {
      "url": "https://mixinkey.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer ${env:MIXINKEY_MCP_TOKEN}" }
    }
  }
}
```

### MCP Inspector (testing)

```bash
npx @modelcontextprotocol/inspector@latest --cli https://mixinkey.vercel.app/api/mcp \
  --transport http --header "Authorization: Bearer $MIXINKEY_MCP_TOKEN" --method tools/list

npx @modelcontextprotocol/inspector@latest --cli https://mixinkey.vercel.app/api/mcp \
  --transport http --header "Authorization: Bearer $MIXINKEY_MCP_TOKEN" \
  --method tools/call --tool-name recommend_next_tracks \
  --tool-arg "title=DON'T BELIEVE IT" --tool-arg "artist=John Summit"
```

## Try it with no keys

`MOCK_APIS=1 MCP_TOKEN=local-test-token pnpm dev` runs the server on the fixture catalog. Point any client above at `http://localhost:3000/api/mcp` with `Bearer local-test-token`. `recommend_next_tracks` for "DON'T BELIEVE IT" by John Summit then returns Static Bloom, Pressure Point and Hold The Floor, all from DJ sets, with tracklist and Beatport links.

## Responses you might see

| Status | Meaning |
| --- | --- |
| 401 with `WWW-Authenticate: Bearer …` | The token is missing or wrong. |
| 503 | `MCP_TOKEN` isn't set on this deployment. |
| 429, JSON-RPC error `-32000` | The per-minute or daily limit was hit. `Retry-After` says when to try again. |

## Limits and next steps

- **Rate limit across instances.** The per-minute limit is counted per instance. For a hard limit across all instances, add a Vercel Firewall rate-limit rule on `/api/mcp`. Hobby plans allow one rule, with a window of 10 s to 10 min.
- **One shared token.** If MixInKey ever needs per-user access, switch to OAuth: `mcp-handler`'s `withMcpAuth` and `protectedResourceHandler` already support it.
- **Preview deployments** behind Vercel Deployment Protection also need the `x-vercel-protection-bypass` header.
