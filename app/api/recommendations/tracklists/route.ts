import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { hashKey, takeDailyRun } from "@/lib/recs/ai/usage";
import { saveSets } from "@/lib/recs/set-store";
import { extractTracklist, isTracklistHost, isUnknownTrack, parseTracklistText, type DjSet } from "@/lib/recs/sets";
import { readVisitorClientId } from "@/lib/visitor-id";

/**
 * "Add a DJ set tracklist": a public tracklist URL (1001Tracklists, YouTube,
 * SoundCloud, MixesDB) or pasted text becomes a stored set that feeds the
 * Played-in-sets source for every seed it contains.
 *
 * One fetch per paste, from the allow-listed hosts only (no logins, no
 * crawling), following at most two redirects that stay on those hosts.
 */

const MIN_TRACKS = 5;
const MAX_HTML_BYTES = 3_000_000;
const PASTES_PER_VISITOR_PER_DAY = 20;
const USER_AGENT = "MixInKey/1.0 (+https://mixinkey.vercel.app; tracklist import)";

async function fetchPage(start: URL): Promise<string> {
  let url = start;
  for (let hop = 0; hop < 3; hop++) {
    if (!isTracklistHost(url)) throw new Error("host");
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    if (!res.ok) throw new Error(`status ${res.status}`);
    const html = await res.text();
    return html.slice(0, MAX_HTML_BYTES);
  }
  throw new Error("redirects");
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const rawUrl = text(body.url, 2000);
  const pasted = text(body.text, 100_000);
  if (!rawUrl && !pasted) {
    return NextResponse.json({ error: "Paste a tracklist link or the tracklist text." }, { status: 400 });
  }

  const visitor = readVisitorClientId(request) ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anonymous";
  if (!(await takeDailyRun(`paste:${hashKey(visitor)}`, PASTES_PER_VISITOR_PER_DAY))) {
    return NextResponse.json({ error: "That's enough tracklists for today. Try again tomorrow." }, { status: 429 });
  }

  let parsed: Omit<DjSet, "notability" | "origin">;
  if (rawUrl && !pasted) {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return NextResponse.json({ error: "That doesn't look like a link." }, { status: 400 });
    }
    if (!isTracklistHost(url)) {
      return NextResponse.json(
        { error: "Links from 1001Tracklists, YouTube, SoundCloud or MixesDB only. For anything else, paste the tracklist text." },
        { status: 400 }
      );
    }
    try {
      parsed = extractTracklist(url, await fetchPage(url));
    } catch (err) {
      console.warn("[tracklists] Fetch failed:", { host: url.hostname, err: err instanceof Error ? err.message : err });
      return NextResponse.json(
        { error: "Couldn't read that page (it may need a login or block apps). Paste the tracklist text instead." },
        { status: 422 }
      );
    }
  } else {
    const digest = createHash("sha256").update(pasted).digest("hex").slice(0, 16);
    parsed = { url: rawUrl || `pasted:${digest}`, title: "", dj: null, date: null, tracks: parseTracklistText(pasted) };
  }

  // "ID - ID" rows keep their places in the set, but only known tracks count.
  const known = parsed.tracks.filter((t) => !isUnknownTrack(t)).length;
  if (known < MIN_TRACKS) {
    return NextResponse.json(
      { error: `Found ${known} tracks; a tracklist needs at least ${MIN_TRACKS} “Artist - Title” lines.` },
      { status: 422 }
    );
  }

  const title = text(body.title, 200) || parsed.title || "Pasted tracklist";
  const set: DjSet = { ...parsed, title, dj: text(body.dj, 120) || parsed.dj, notability: 0.5, origin: "pasted" };
  await saveSets([set]);
  return NextResponse.json({
    set: { url: set.url, title: set.title, date: set.date, tracks: known },
    message: `Added ${known} tracks from “${set.title}”.`,
  });
}
