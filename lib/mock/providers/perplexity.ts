/**
 * Perplexity fixtures: `POST /chat/completions` (and its `/v1/sonar` alias)
 * and `POST /v1/agent`, answering Dig's research prompts with the documented
 * response shapes and a structured JSON answer drawn from the shared catalog.
 *
 * It reads the prompt the way a model would: `Angle: <angle>` and `Return N
 * tracks` (see `lib/dig/prompts.ts`), the brief's styles (afro, garage, deep,
 * disco, tech, soulful, vocal…), tracks the DJ wants (included first), the
 * "Don't suggest" list and, for a refill, the 🔥 tracks to find more like.
 * Catalog tracks are ranked by fit, dealt round-robin to the three angles
 * (edits lean popular, underground lean obscure, era lean older) with a few
 * deliberate cross-angle duplicates, two wildcards per angle and one
 * invented track per angle that Spotify won't find.
 *
 * Web-stated BPM/key vary on purpose (by a hash of the track), so confidence
 * varies: mostly the catalog value; some half-time listings, relative or
 * next-door keys, a BPM a few off, or nothing stated. Together with the
 * catalog's provider overrides and gaps this gives high, medium and low
 * confidence rows in one run.
 *
 * Festival Match's festival-page lookups (`lib/festival/research.ts`) are
 * answered from `lib/mock/festival.ts` instead.
 */
import {
  artistLine,
  baseTitle,
  hashInts,
  MOCK_TRACKS,
  normalizeText,
  type MockTrack,
} from "@/lib/mock/catalog";
import { mockFestivalAnswer } from "@/lib/mock/festival";
import { json, type MockProvider, type MockRequest } from "@/lib/mock/http";

type Angle = "edits" | "underground" | "era" | "refill";

const STYLE_WORDS: [RegExp, string[]][] = [
  [/afro|amapiano|kwaito/i, ["afro house", "deep afro house", "afro tech", "afrobeats"]],
  [/garage|ukg|2[- ]?step|speed garage|bassline/i, ["uk garage", "2-step", "speed garage", "bassline", "uk funky"]],
  [/deep/i, ["deep house", "organic house", "lo-fi house"]],
  [/disco|funk|boogie/i, ["disco house", "nu disco", "disco", "funk", "italo disco", "cosmic disco"]],
  [/tech\b|tech house|tech-house/i, ["tech house", "minimal tech house", "latin house"]],
  [/soulful|gospel/i, ["soulful house", "gospel house"]],
  [/vocal|singalong|anthem/i, ["vocal house", "soulful house"]],
  [/latin|reggaeton/i, ["latin house"]],
  [/piano|italo/i, ["piano house", "italo house"]],
  [/french|filter/i, ["french house", "filter house"]],
  [/balearic|sunset|golden hour|rooftop|day party/i, ["balearic", "organic house", "deep house", "nu disco"]],
];

const INVENTED: Record<Angle, { artist: string; title: string; mix: string }> = {
  edits: { artist: "Nova Reyes", title: "Midnight Signal", mix: "Club Edit" },
  underground: { artist: "Kaleo Drift", title: "Tidewater", mix: "Original Mix" },
  era: { artist: "The Basement Union", title: "Remember the Rave", mix: "98 Vocal Mix" },
  refill: { artist: "Sela Moon", title: "Low Orbit", mix: "Extended Mix" },
};

const slug = (text: string) => normalizeText(text).replace(/ /g, "-");

function promptOf(body: Record<string, unknown>): string {
  if (Array.isArray(body.messages)) {
    return body.messages
      .map((m) => (m && typeof m === "object" && (m as { role?: string }).role === "user" ? String((m as { content?: unknown }).content ?? "") : ""))
      .join("\n");
  }
  return typeof body.input === "string" ? body.input : "";
}

/** "- Artist — Title" lines under a heading, up to the next blank line. */
function listUnder(prompt: string, heading: RegExp): { artist: string; title: string }[] {
  const match = heading.exec(prompt);
  if (!match) return [];
  const block = prompt.slice(match.index + match[0].length).split(/\n\s*\n/)[0];
  return block
    .split("\n")
    .map((line) => /^-\s*(.+?)\s+—\s+(.+?)(?:\s+\(.+\))?$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => m != null)
    .map((m) => ({ artist: m[1], title: m[2] }));
}

const findTrack = (ref: { artist: string; title: string }) =>
  MOCK_TRACKS.find(
    (t) =>
      normalizeText(baseTitle(t.title)) === normalizeText(baseTitle(ref.title)) &&
      t.artists.some((a) => normalizeText(ref.artist).includes(normalizeText(a.name)))
  );

/** Styles the brief asks for: its own words and its genre chips (not the taste profile's quiz lines). */
function wantedStyles(prompt: string, refillSeeds: MockTrack[]): Set<string> {
  const brief = /The brief, in the DJ's words:\n([\s\S]*?)(?:\n\s*\n|$)/.exec(prompt)?.[1] ?? "";
  const chips = /^Genres\/styles: (.*)$/m.exec(prompt)?.[1] ?? "";
  const text = `${brief}\n${chips}`;
  const styles = new Set<string>(refillSeeds.flatMap((t) => t.genres));
  for (const [pattern, genres] of STYLE_WORDS) if (pattern.test(text)) genres.forEach((g) => styles.add(g));
  if (styles.size === 0) ["house", "vocal house", "deep house", "uk garage", "afro house"].forEach((g) => styles.add(g));
  return styles;
}

const fit = (track: MockTrack, styles: Set<string>) => track.genres.filter((g) => styles.has(g)).length;
const year = (track: MockTrack) => Number(track.album.releaseDate.slice(0, 4));
const hash = (track: MockTrack, salt: string) => hashInts(`${salt}:${track.id}`, 1)[0];

/** What the web says about a track's BPM and key (deliberately imperfect). Also used by the demo pool seed. */
export function webReading(track: MockTrack): { bpm: number | null; key: string | null } {
  const roll = hash(track, "web") % 100;
  const { number, letter } = track.camelot;
  const relative = `${number}${letter === "A" ? "B" : "A"}`;
  const nextDoor = `${(number % 12) + 1}${letter}`;
  if (roll < 60) return { bpm: track.bpm, key: track.camelot.label };
  if (roll < 70) return { bpm: track.bpm >= 128 ? track.bpm / 2 : track.bpm, key: track.camelot.musicalKey };
  if (roll < 78) return { bpm: track.bpm, key: relative };
  if (roll < 85) return { bpm: track.bpm + (roll % 2 === 0 ? 3 : -2), key: track.camelot.label };
  if (roll < 90) return { bpm: track.bpm, key: nextDoor };
  return { bpm: null, key: null };
}

const versionOf = (track: MockTrack) => /\s+-\s+(.*)$/.exec(track.title)?.[1] ?? null;

function why(track: MockTrack, angle: Angle): string {
  const genre = track.genres[0];
  const lines: Record<Angle, string> = {
    edits: `A ${genre} rework that a crowd recognises, built for the floor at ${track.bpm}.`,
    underground: `Deep ${genre} cut from ${track.artists[0].name}; the kind of record heads ask about.`,
    era: `${year(track)} ${genre} that still lands, and sits right next to newer edits.`,
    refill: `Same lane as your 🔥 picks: ${genre} with the same groove.`,
  };
  return lines[angle];
}

/** The pages a search cites for a track: Beatport always; Traxsource, Discogs, and for some tracks the artist's SoundCloud upload or Hypeddit free download. Also used by the demo pool seed. */
export function sources(track: MockTrack, angle: Angle): { label: string; url: string }[] {
  const [n] = hashInts(`src:${track.id}`, 1);
  const title = slug(baseTitle(track.title));
  const artist = slug(track.artists[0].name);
  const list = [{ label: "Beatport", url: `https://www.beatport.com/track/${title}/${10_000_000 + (n % 9_000_000)}` }];
  if (n % 3 === 0) list.push({ label: "Traxsource", url: `https://www.traxsource.com/track/${1_000_000 + (n % 9_000_000)}/${title}` });
  if (angle === "era") list.push({ label: "Discogs", url: `https://www.discogs.com/release/${100_000 + (n % 900_000)}` });
  if (n % 5 === 1) list.push({ label: "SoundCloud", url: `https://soundcloud.com/${artist}/${title}` });
  if (n % 7 === 3) list.push({ label: "Hypeddit", url: `https://hypeddit.com/${artist.replace(/-/g, "")}/${title}` });
  return list;
}

function candidate(track: MockTrack, angle: Angle, wildcard: boolean) {
  const reading = webReading(track);
  return {
    artist: artistLine(track),
    title: baseTitle(track.title),
    mix: versionOf(track) ?? (angle === "edits" ? "Extended Mix" : null),
    label: `${track.artists[0].name.split(" ")[0]} Records`,
    year: year(track),
    bpm: reading.bpm,
    key: reading.key,
    genre: track.genres[0],
    energy: Math.max(1, Math.min(10, Math.round(track.energy * 10))),
    why_it_fits: why(track, angle),
    wildcard,
    sources: sources(track, angle),
  };
}

/** The research answer for one prompt. */
export function mockResearchAnswer(prompt: string): { tracks: ReturnType<typeof candidate>[] | object[]; notes: string } {
  const angle = (/^Angle:\s*(\w+)/m.exec(prompt)?.[1] ?? "edits") as Angle;
  const count = Math.max(1, Math.min(60, Number(/Return (\d+) tracks/.exec(prompt)?.[1] ?? 25)));
  const avoid = new Set(listUnder(prompt, /Don't suggest these again:\n/).map(findTrack).filter(Boolean));
  const wanted = listUnder(prompt, /Tracks the DJ already wants[^\n]*\n/).map(findTrack).filter((t): t is MockTrack => !!t);
  const seeds = listUnder(prompt, /The DJ's 🔥 tracks:\n/).map(findTrack).filter((t): t is MockTrack => !!t);
  const styles = wantedStyles(prompt, seeds);

  const seedStyles = new Set(seeds.flatMap((t) => t.genres));
  const ranked = MOCK_TRACKS.filter((t) => !avoid.has(t) && !seeds.includes(t))
    .map((track) => ({ track, score: fit(track, seedStyles) * 20 + fit(track, styles) * 10 + (hash(track, "order") % 7) }))
    .sort((a, b) => b.score - a.score)
    .map(({ track }) => track);

  // Deal the ranked tracks round-robin so the three angles mostly differ.
  const slot = { edits: 0, underground: 1, era: 2, refill: 0 }[angle];
  const dealt = angle === "refill" ? ranked : ranked.filter((_, i) => i % 3 === slot);
  const order: Record<Angle, (a: MockTrack, b: MockTrack) => number> = {
    edits: (a, b) => b.popularity - a.popularity,
    underground: (a, b) => a.popularity - b.popularity,
    era: (a, b) => year(a) - year(b),
    refill: () => 0,
  };
  const relevant = dealt.filter((t) => fit(t, styles) > 0).sort(order[angle]);
  const rest = dealt.filter((t) => fit(t, styles) === 0);
  // A few tracks another angle also finds, so dedupe has work to do.
  const shared = angle === "refill" ? [] : ranked.filter((_, i) => i % 3 === (slot + 1) % 3).slice(0, 3);

  // Two wildcards from outside the brief's styles (or its least-fitting picks), placed early so they make the cut.
  const wildcards = new Set(angle === "refill" ? [] : (rest.length >= 2 ? rest : relevant.slice(-2)).slice(0, 2));
  const picks = [...(angle === "edits" ? wanted : []), ...shared, ...relevant, ...rest].filter(
    (track, i, list) => list.indexOf(track) === i && !wildcards.has(track)
  );
  [...wildcards].forEach((track, i) => picks.splice(Math.min(picks.length, 7 + i * 8), 0, track));
  const tracks: object[] = picks.slice(0, Math.max(0, count - 1)).map((t) => candidate(t, angle, wildcards.has(t)));
  const invented = INVENTED[angle];
  tracks.splice(Math.min(tracks.length, 4), 0, {
    ...invented,
    year: 2025,
    bpm: 124,
    key: "9A",
    genre: [...styles][0],
    energy: 6,
    why_it_fits: "Fresh promo doing the rounds this month.",
    wildcard: false,
    sources: [{ label: "SoundCloud", url: `https://soundcloud.com/${slug(invented.artist)}/${slug(invented.title)}` }],
  });
  return {
    tracks,
    notes: `Searched Beatport, Traxsource and DJ charts for ${[...styles].slice(0, 3).join(", ")}; ${angle} angle.`,
  };
}

/** The pages a research answer cites: its tracks' sources. */
const researchUrls = (answer: ReturnType<typeof mockResearchAnswer>) =>
  [...new Set(answer.tracks.flatMap((t) => ((t as { sources?: { url: string }[] }).sources ?? []).map((s) => s.url)))].slice(0, 12);

function handle(req: MockRequest): Response {
  const path = req.url.pathname;
  const chat = path === "/chat/completions" || path === "/v1/sonar";
  if (req.method !== "POST" || (!chat && path !== "/v1/agent")) {
    return json({ error: { message: `No route for ${req.method} ${path}`, type: "not_found", code: 404 } }, 404);
  }
  if (!req.headers.get("authorization")?.startsWith("Bearer ")) {
    return json({ error: { message: "Missing API key", type: "unauthorized", code: 401 } }, 401);
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(req.body ?? "");
  } catch {
    return json({ error: { message: "Invalid JSON body", type: "invalid_request", code: 400 } }, 400);
  }
  const prompt = promptOf(body);
  // ─── Festival Match (Phase 7): a festival-page lookup gets the fixture festival (lib/mock/festival.ts).
  const festival = mockFestivalAnswer(prompt);
  const answer = festival?.answer ?? mockResearchAnswer(prompt);
  const content = JSON.stringify(answer);
  const urls = festival?.citations ?? researchUrls(answer as ReturnType<typeof mockResearchAnswer>);
  const results = urls.map((url) => ({ title: url.split("/")[2], url, date: "2026-11-30", last_updated: "2026-12-01", snippet: "", source: "web" }));
  const usage = { prompt_tokens: 900, completion_tokens: Math.round(content.length / 4), total_tokens: 900 + Math.round(content.length / 4) };
  const model = String(body.model ?? "sonar-pro");
  const id = `mock-${hashInts(content, 1)[0].toString(16)}`;

  if (chat) {
    return json({
      id,
      model,
      created: Math.floor(Date.now() / 1000),
      object: "chat.completion",
      usage,
      citations: urls,
      search_results: results,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
    });
  }
  return json({
    id,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model,
    output: [
      { type: "search_results", queries: ["dj research"], results: results.map((r, i) => ({ id: i + 1, ...r })) },
      { type: "message", id: `msg-${id}`, status: "completed", role: "assistant", content: [{ type: "output_text", text: content, annotations: [] }] },
    ],
    usage: { input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens, total_tokens: usage.total_tokens },
  });
}

export const perplexity: MockProvider = {
  name: "perplexity",
  hosts: ["api.perplexity.ai"],
  latencyMs: 1500,
  failure: 500,
  handle,
  error: (status) =>
    json(
      { error: { message: status === 429 ? "Rate limit exceeded" : status === 401 ? "Invalid API key" : "Internal server error", type: "api_error", code: status } },
      status,
      status === 429 ? { "retry-after": "1" } : undefined
    ),
};

/** The catalog track a mock candidate refers to (tests, demo seed). */
export const mockCatalogTrack = (artist: string, title: string) => findTrack({ artist, title });
