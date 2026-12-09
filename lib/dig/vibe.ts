/**
 * The second way into Dig: seed one track, answer six vibe questions with
 * buttons and emoji (no chat box), and get a brief + settings that start the
 * same research as a written brief. Pure; client and server.
 *
 * `vibeBrief(seed, answers)` writes the brief in the DJ's voice (the seed's
 * BPM, key and styles, the room, slot, crowd, energy, vocals and era), puts
 * the seed in `wanted` so it lands in the pool, and maps the answers onto
 * Krate's settings: crowd type, energy range, popularity and decades.
 * Unanswered questions are left out.
 *
 * Used by the Dig UI's seed flow, which then creates the gig
 * (`POST /api/gigs`) and starts research (`POST /api/gigs/[id]/research`).
 * Key exports: `VIBE_QUESTIONS`, `VibeAnswers`, `VibeSeed`, `vibeBrief`,
 * `isVibeComplete`.
 */
import type { BriefSettings } from "@/lib/dig/brief";

export interface VibeOption {
  id: string;
  emoji: string;
  label: string;
}

export interface VibeQuestion {
  id: "room" | "slot" | "crowd" | "energy" | "vocals" | "era";
  prompt: string;
  options: readonly VibeOption[];
}

export const VIBE_QUESTIONS = [
  {
    id: "room",
    prompt: "How big is the room?",
    options: [
      { id: "house", emoji: "🏠", label: "House party" },
      { id: "bar", emoji: "🍸", label: "Bar or lounge" },
      { id: "club", emoji: "🪩", label: "Club" },
      { id: "festival", emoji: "🎪", label: "Festival" },
    ],
  },
  {
    id: "slot",
    prompt: "When do you play?",
    options: [
      { id: "warmup", emoji: "🌅", label: "Warm-up" },
      { id: "peak", emoji: "🌙", label: "Peak time" },
      { id: "late", emoji: "🌌", label: "After hours" },
      { id: "day", emoji: "☀️", label: "Day party" },
    ],
  },
  {
    id: "crowd",
    prompt: "Who's on the floor?",
    options: [
      { id: "heads", emoji: "🎧", label: "Heads" },
      { id: "mixed", emoji: "🕺", label: "Mixed crowd" },
      { id: "party", emoji: "🎉", label: "Party people" },
    ],
  },
  {
    id: "energy",
    prompt: "Where should the energy sit?",
    options: [
      { id: "chill", emoji: "🌊", label: "Chill" },
      { id: "build", emoji: "📈", label: "Build it up" },
      { id: "peak", emoji: "🔥", label: "Full peak" },
    ],
  },
  {
    id: "vocals",
    prompt: "Vocals?",
    options: [
      { id: "vocal", emoji: "🎤", label: "Big vocals" },
      { id: "instrumental", emoji: "🎛️", label: "Mostly instrumental" },
      { id: "both", emoji: "🤝", label: "A bit of both" },
    ],
  },
  {
    id: "era",
    prompt: "Which era?",
    options: [
      { id: "fresh", emoji: "🆕", label: "Fresh releases" },
      { id: "mixed", emoji: "🔁", label: "Mix of eras" },
      { id: "throwback", emoji: "📼", label: "Throwbacks" },
    ],
  },
] as const satisfies readonly VibeQuestion[];

export type VibeQuestionId = (typeof VIBE_QUESTIONS)[number]["id"];
export type VibeAnswers = Partial<Record<VibeQuestionId, string>>;

/** The seed track (any `Track`-like object). */
export interface VibeSeed {
  spotify_id: string | null;
  title: string;
  artist: string;
  mix?: string | null;
  bpm: number | null;
  camelot: string | null;
  genres: string[];
}

const CROWD_TYPE: Record<string, string> = { house: "House party", bar: "Bar / lounge", club: "Club", festival: "Festival" };
const ENERGY: Record<string, [number, number]> = { chill: [3, 5], build: [4, 8], peak: [7, 10] };
const POPULARITY: Record<string, number> = { heads: 20, mixed: 50, party: 80 };

const ROOM_TEXT: Record<string, string> = {
  house: "a house party",
  bar: "a bar or lounge",
  club: "a club",
  festival: "a festival stage",
};
const SLOT_TEXT: Record<string, string> = {
  warmup: "the warm-up slot",
  peak: "peak time",
  late: "the after-hours slot",
  day: "a daytime party",
};
const CROWD_TEXT: Record<string, string> = {
  heads: "a crowd of heads who want deeper, underground cuts",
  mixed: "a mixed crowd: some heads, some casual dancers",
  party: "a party crowd that wants tracks they know",
};
const ENERGY_TEXT: Record<string, string> = {
  chill: "Keep the energy relaxed, 3 to 5 out of 10.",
  build: "Build the energy steadily, from 4 up to 8 out of 10.",
  peak: "Keep the energy high, 7 to 10 out of 10.",
};
const VOCALS_TEXT: Record<string, string> = {
  vocal: "Lean on big vocal tracks and hooks people sing back.",
  instrumental: "Mostly instrumentals, dubs and DJ tools.",
  both: "Mix vocal tracks with instrumentals.",
};
const ERA_TEXT: Record<string, string> = {
  fresh: "Favour releases from the last two years.",
  mixed: "Any era is fine.",
  throwback: "Lean on throwbacks and classics, and modern edits of them.",
};

export function isVibeComplete(answers: VibeAnswers): boolean {
  return VIBE_QUESTIONS.every((q) => q.options.some((o) => o.id === answers[q.id]));
}

const describeSeed = (seed: VibeSeed) => {
  const facts = [seed.bpm ? `${Math.round(seed.bpm)} BPM` : null, seed.camelot, seed.genres.slice(0, 3).join(", ") || null]
    .filter(Boolean)
    .join(", ");
  const title = seed.mix ? `${seed.title} (${seed.mix})` : seed.title;
  return `"${title}" by ${seed.artist}${facts ? ` (${facts})` : ""}`;
};

/**
 * A gig name, brief and settings from a seed track and vibe answers, ready
 * for `POST /api/gigs` (`{ name, brief, brief_settings }`).
 */
export function vibeBrief(
  seed: VibeSeed,
  answers: VibeAnswers,
  { year = new Date().getFullYear() }: { year?: number } = {}
): { name: string; brief: string; brief_settings: BriefSettings } {
  const { room, slot, crowd, energy, vocals, era } = answers;
  const where = [room && ROOM_TEXT[room], slot && SLOT_TEXT[slot]].filter(Boolean).join(", ");
  const sentences = [
    `Build a pool around ${describeSeed(seed)}${where ? ` for ${where}` : ""}.`,
    crowd && CROWD_TEXT[crowd] ? `It's ${CROWD_TEXT[crowd]}.` : null,
    seed.bpm ? `Stay within a few BPM of ${Math.round(seed.bpm)} and in keys that mix with ${seed.camelot ?? "it"}.` : null,
    energy && ENERGY_TEXT[energy],
    vocals && VOCALS_TEXT[vocals],
    era && ERA_TEXT[era],
  ].filter(Boolean);

  const settings: BriefSettings = {
    wanted: [{ spotify_id: seed.spotify_id, title: seed.title, artist: seed.artist, mix: seed.mix ?? null }],
    vibe: Object.fromEntries(Object.entries(answers).filter(([, value]) => value)) as Record<string, string>,
  };
  if (room && CROWD_TYPE[room]) settings.crowdType = slot === "day" ? "Rooftop / day party" : CROWD_TYPE[room];
  else if (slot === "day") settings.crowdType = "Rooftop / day party";
  if (energy && ENERGY[energy]) [settings.energyMin, settings.energyMax] = ENERGY[energy];
  if (crowd && POPULARITY[crowd] != null) settings.popularity = POPULARITY[crowd];
  if (seed.genres.length > 0) settings.genres = seed.genres.slice(0, 3);
  const decade = Math.floor(year / 10) * 10;
  if (era === "fresh") [settings.decadeMin, settings.decadeMax] = [decade, decade];
  else if (era === "throwback") [settings.decadeMin, settings.decadeMax] = [1980, Math.min(2020, decade - 10)];

  const slotLabel = VIBE_QUESTIONS[1].options.find((o) => o.id === slot)?.label;
  return {
    name: `${seed.title} vibes${slotLabel ? ` · ${slotLabel}` : ""}`.slice(0, 200),
    brief: sentences.join(" "),
    brief_settings: settings,
  };
}
