/**
 * Studio AI assist, shared by the page and `/api/studio/suggest`: the input
 * (song structure only — sections, bars, BPM, key; never audio), the
 * suggestion shape, a JSON schema for Claude's structured output, validation
 * that keeps every bar inside the real tracks, and rule-based suggestions used
 * in mock mode, without a key, or when Claude is unavailable.
 */
import { z } from "zod";
import { drumLoopBars, type EditOp } from "@/lib/studio/edits";
import { tempoMatch } from "@/lib/studio/mashup";
import type { SectionLabel } from "@/lib/studio/structure";

const SECTION_LABELS = ["intro", "groove", "build", "drop", "breakdown", "outro"] as const;

const SectionInput = z.object({
  label: z.enum(SECTION_LABELS),
  start: z.number().int().min(0),
  bars: z.number().int().min(1),
  vocals: z.boolean(),
  drums: z.boolean(),
});

/** Structure only. Unknown keys (a file's title or artist from an older page) are stripped, so they never reach Claude. */
const TrackInput = z.object({
  bpm: z.number().min(40).max(250),
  camelot: z.string().max(4),
  bars: z.number().int().min(1).max(2000),
  sections: z.array(SectionInput).max(200),
});

export const AssistInputSchema = z.object({ a: TrackInput, b: TrackInput });
export type AssistInput = z.infer<typeof AssistInputSchema>;
export type AssistTrack = AssistInput["a"];

export type AssistSuggestion =
  | { kind: "pair"; title: string; reason: string; vocalStart: number; bars: number; landing: number }
  | { kind: "edit"; title: string; reason: string; track: "a" | "b"; edit: EditOp };

export interface AssistResponse {
  source: "claude" | "rules";
  suggestions: AssistSuggestion[];
  note?: string;
}

/** Claude's output shape: flat, with nulls for fields a kind doesn't use. */
export const SUGGESTIONS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["suggestions"],
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "title", "reason", "vocalStart", "bars", "landing", "track", "edit", "editBars", "editFrom", "editTo"],
        properties: {
          kind: { type: "string", enum: ["pair", "edit"] },
          title: { type: "string" },
          reason: { type: "string" },
          vocalStart: { type: ["integer", "null"] },
          bars: { type: ["integer", "null"] },
          landing: { type: ["integer", "null"] },
          track: { type: ["string", "null"], enum: ["a", "b", null] },
          edit: { type: ["string", "null"], enum: ["extend-intro", "extend-outro", "cut", "drum-intro", null] },
          editBars: { type: ["integer", "null"] },
          editFrom: { type: ["integer", "null"] },
          editTo: { type: ["integer", "null"] },
        },
      },
    },
  },
} as const;

const ClaudeSuggestion = z.object({
  kind: z.enum(["pair", "edit"]),
  title: z.string().min(1).max(160),
  reason: z.string().max(400),
  vocalStart: z.number().int().nullable(),
  bars: z.number().int().nullable(),
  landing: z.number().int().nullable(),
  track: z.enum(["a", "b"]).nullable(),
  edit: z.enum(["extend-intro", "extend-outro", "cut", "drum-intro"]).nullable(),
  editBars: z.number().int().nullable(),
  editFrom: z.number().int().nullable(),
  editTo: z.number().int().nullable(),
});

/**
 * Bars of B that `bars` of A's vocal cover once it's tempo-matched as the
 * mashup editor does: the same at straight time, twice as many when the
 * vocal is counted at double time, half as many at half time.
 */
function barsOnB(input: AssistInput, bars: number): number {
  const { mode } = tempoMatch(input.a.bpm, input.b.bpm);
  return mode === "double" ? bars * 2 : mode === "half" ? bars / 2 : bars;
}

/** Most bars of A's vocal that fit on B from bar `landing` to B's end. */
const barsToEndOfB = (input: AssistInput, landing: number) => Math.floor((input.b.bars - landing) / barsOnB(input, 1));

/**
 * Keeps only suggestions that fit the tracks: pairs inside A and B (the whole
 * tempo-matched vocal, not just where it lands), edits with
 * sane lengths and ranges. Anything else is dropped, never "fixed".
 */
export function validateSuggestions(raw: unknown, input: AssistInput): AssistSuggestion[] {
  const parsed = z.object({ suggestions: z.array(z.unknown()) }).safeParse(raw);
  if (!parsed.success) return [];
  const out: AssistSuggestion[] = [];
  for (const item of parsed.data.suggestions) {
    const s = ClaudeSuggestion.safeParse(item);
    if (!s.success) continue;
    const v = s.data;
    if (v.kind === "pair") {
      const { vocalStart, bars, landing } = v;
      if (vocalStart == null || bars == null || landing == null || bars < 1) continue;
      if (vocalStart < 0 || vocalStart + bars > input.a.bars || landing < 0 || landing + barsOnB(input, bars) > input.b.bars) continue;
      out.push({ kind: "pair", title: v.title, reason: v.reason, vocalStart, bars, landing });
    } else {
      const track = v.track ? input[v.track] : null;
      const edit = toEdit(v, track?.bars ?? 0);
      if (!v.track || !edit) continue;
      out.push({ kind: "edit", title: v.title, reason: v.reason, track: v.track, edit });
    }
  }
  return out.slice(0, 5);
}

function toEdit(v: z.infer<typeof ClaudeSuggestion>, total: number): EditOp | null {
  const n = v.editBars;
  if (v.edit === "extend-intro" || v.edit === "extend-outro") {
    return n && n > 0 && n <= 64 ? { kind: v.edit, bars: n } : null;
  }
  if (v.edit === "drum-intro") {
    const from = v.editFrom ?? 0;
    return n && n > 0 && n <= 64 && from >= 0 && from + drumLoopBars(total) <= total ? { kind: "drum-intro", bars: n, from } : null;
  }
  if (v.edit === "cut") {
    const { editFrom: from, editTo: to } = v;
    return from != null && to != null && from >= 0 && to > from && to <= total ? { kind: "cut", from, to } : null;
  }
  return null;
}

const first = (t: AssistTrack, ...labels: SectionLabel[]) =>
  labels.map((l) => t.sections.find((s) => s.label === l)).find(Boolean);

/** Rule-based ideas: the vocal on the drop (and teased in the build), plus DJ-friendly edits. */
export function ruleBasedSuggestions(input: AssistInput): AssistSuggestion[] {
  const { a, b } = input;
  const out: AssistSuggestion[] = [];
  const vocal =
    [...a.sections].filter((s) => s.vocals).sort((x, y) => y.bars - x.bars)[0] ?? first(a, "drop", "groove");
  const drop = first(b, "drop", "groove");
  if (vocal && drop && barsToEndOfB(input, drop.start) >= 1) {
    const bars = Math.min(vocal.bars, barsToEndOfB(input, drop.start));
    out.push({
      kind: "pair",
      title: `Drop A's vocal (bars ${vocal.start + 1}–${vocal.start + bars}) on bar ${drop.start + 1} of B`,
      reason: `That's where B's ${drop.label} starts, so the hook arrives with the full groove.`,
      vocalStart: vocal.start,
      bars,
      landing: drop.start,
    });
    const build = first(b, "build");
    if (build && vocal.bars >= 4 && barsToEndOfB(input, build.start) >= 4) {
      out.push({
        kind: "pair",
        title: `Tease 4 bars of A's vocal at bar ${build.start + 1} of B`,
        reason: `A short taste over B's build sets up the drop without giving it away.`,
        vocalStart: vocal.start,
        bars: 4,
        landing: build.start,
      });
    }
  }
  for (const [key, t] of [["a", a], ["b", b]] as const) {
    const intro = t.sections[0];
    const firstDrums = t.sections.find((s) => s.drums);
    if (firstDrums && firstDrums.start + drumLoopBars(t.bars) <= t.bars && (!intro || intro.label !== "intro" || intro.bars < 16)) {
      out.push({
        kind: "edit",
        title: `16-bar drum intro on ${key.toUpperCase()}`,
        reason: `Gives you 16 clean bars of drums to mix in on, starting from bar ${firstDrums.start + 1}.`,
        track: key,
        edit: { kind: "drum-intro", bars: 16, from: firstDrums.start },
      });
    }
    const breakdown = t.sections.find((s) => s.label === "breakdown" && s.bars > 16);
    if (breakdown) {
      out.push({
        kind: "edit",
        title: `Shorten ${key.toUpperCase()}'s breakdown to 8 bars`,
        reason: `Its ${breakdown.bars}-bar breakdown is long for a club floor.`,
        track: key,
        edit: { kind: "cut", from: breakdown.start + 8, to: breakdown.start + breakdown.bars },
      });
    }
  }
  return out.slice(0, 5);
}

/** Which structure suggestions were made for: they only apply to that exact input (bars, sections, tempo, key). */
export const assistInputKey = (input: AssistInput): string => JSON.stringify(input);

/**
 * The suggestions to show and apply now: the response made for the current
 * input, or none once either track's structure changed (their bar ranges
 * belong to the old grid).
 */
export const currentSuggestions = (made: { key: string | null; response: AssistResponse | null }, key: string): AssistResponse | null =>
  made.key === key ? made.response : null;
