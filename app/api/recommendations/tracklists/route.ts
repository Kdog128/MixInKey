import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { int } from "@/lib/recs/ai/config";
import { hashKey, takeDailyRun } from "@/lib/recs/ai/usage";
import { saveSets } from "@/lib/recs/set-store";
import { extractTracklist, isTracklistHost, isUnknownTrack, parseTracklistText, type DjSet } from "@/lib/recs/sets";
import { readVisitorClientId } from "@/lib/visitor-id";

/**
 * "Add a DJ set tracklist": a public tracklist URL (1001Tracklists, YouTube,
 * SoundCloud, MixesDB) or pasted text becomes a stored set that feeds the
 * Played-in-sets source for every seed it contains — for every visitor.
 *
 * One fetch per paste, from the allow-listed hosts only (no logins, no
 * crawling), following at most two redirects that stay on those hosts.
 * Pasted text is stored as `pasted:<digest>`, never under a link the caller
 * names, so nobody can replace a real tracklist or put their own link on
 * other visitors' cards. Daily caps per visitor, per IP and site-wide
 * (`RECS_PASTE_DAILY_CAP`) bound how much anyone can add; input that's
 * refused doesn't count.
 */

const MIN_TRACKS = 5;
const MAX_HTML_BYTES = 3_000_000;
const PASTES_PER_VISITOR_PER_DAY = 20;
/** Visitor ids are self-minted; a venue or office shares an IP, so this one is looser. */
const PASTES_PER_IP_PER_DAY = 40;
const PASTES_PER_DAY = 200;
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

/** One paste against today's caps: this visitor, this IP, the whole site. */
async function takePaste(request: NextRequest): Promise<boolean> {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "local";
  const visitor = readVisitorClientId(request) ?? ip;
  return (
    (await takeDailyRun(`paste:${hashKey(visitor)}`, PASTES_PER_VISITOR_PER_DAY)) &&
    (await takeDailyRun(`paste:ip:${hashKey(ip)}`, PASTES_PER_IP_PER_DAY)) &&
    (await takeDailyRun("paste:site", int(process.env.RECS_PASTE_DAILY_CAP, PASTES_PER_DAY)))
  );
}

const tooMany = () => NextResponse.json({ error: "That's enough tracklists for today. Try again tomorrow." }, { status: 429 });

/** "ID - ID" rows keep their places in the set, but only known tracks count. */
const known = (tracks: DjSet["tracks"]) => tracks.filter((t) => !isUnknownTrack(t)).length;

const tooShort = (found: number) =>
  NextResponse.json({ error: `Found ${found} tracks; a tracklist needs at least ${MIN_TRACKS} “Artist - Title” lines.` }, { status: 422 });

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const rawUrl = text(body.url, 2000);
  const pasted = text(body.text, 100_000);
  if (!rawUrl && !pasted) {
    return NextResponse.json({ error: "Paste a tracklist link or the tracklist text." }, { status: 400 });
  }

  let parsed: Omit<DjSet, "notability" | "origin">;
  if (pasted) {
    // Text is stored under its own digest, whatever link came with it.
    const digest = createHash("sha256").update(pasted).digest("hex").slice(0, 16);
    parsed = { url: `pasted:${digest}`, title: "", dj: null, date: null, tracks: parseTracklistText(pasted) };
    if (known(parsed.tracks) < MIN_TRACKS) return tooShort(known(parsed.tracks));
    if (!(await takePaste(request))) return tooMany();
  } else {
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
    if (!(await takePaste(request))) return tooMany();
    try {
      parsed = extractTracklist(url, await fetchPage(url));
    } catch (err) {
      console.warn("[tracklists] Fetch failed:", { host: url.hostname, err: err instanceof Error ? err.message : err });
      return NextResponse.json(
        { error: "Couldn't read that page (it may need a login or block apps). Paste the tracklist text instead." },
        { status: 422 }
      );
    }
    if (known(parsed.tracks) < MIN_TRACKS) return tooShort(known(parsed.tracks));
  }

  const title = text(body.title, 200) || parsed.title || "Pasted tracklist";
  const set: DjSet = { ...parsed, title, dj: text(body.dj, 120) || parsed.dj, notability: 0.5, origin: "pasted" };
  await saveSets([set]);
  return NextResponse.json({
    set: { url: set.url, title: set.title, date: set.date, tracks: known(set.tracks) },
    message: `Added ${known(set.tracks)} tracks from “${set.title}”.`,
  });
}
