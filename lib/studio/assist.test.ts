import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ruleBasedSuggestions, validateSuggestions, type AssistInput } from "@/lib/studio/assist";

const create = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status = 500;
  }
  class RateLimitError extends APIError {}
  class Anthropic {
    static APIError = APIError;
    static RateLimitError = RateLimitError;
    beta = { messages: { create: (...args: unknown[]) => create(...args) } };
  }
  return { default: Anthropic };
});

/** The shared usage counter (`recs_ai_take_run`); null = no database, like a deploy without Supabase. */
const counter = vi.hoisted(() => ({ rpc: null as null | ((name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: null }>) }));
vi.mock("@/lib/supabase", () => ({ createSupabaseServerClient: () => (counter.rpc ? { rpc: counter.rpc } : null) }));

const input: AssistInput = {
  a: {
    bpm: 120,
    camelot: "10A",
    bars: 16,
    sections: [
      { label: "intro", start: 0, bars: 4, vocals: false, drums: true },
      { label: "drop", start: 4, bars: 8, vocals: true, drums: true },
      { label: "outro", start: 12, bars: 4, vocals: false, drums: true },
    ],
  },
  b: {
    bpm: 124,
    camelot: "8A",
    bars: 64,
    sections: [
      { label: "intro", start: 0, bars: 8, vocals: false, drums: true },
      { label: "build", start: 8, bars: 8, vocals: false, drums: true },
      { label: "drop", start: 16, bars: 16, vocals: false, drums: true },
      { label: "breakdown", start: 32, bars: 24, vocals: false, drums: false },
      { label: "outro", start: 56, bars: 8, vocals: false, drums: true },
    ],
  },
};

const raw = (over: Record<string, unknown>) => ({
  kind: "pair",
  title: "t",
  reason: "r",
  vocalStart: null,
  bars: null,
  landing: null,
  track: null,
  edit: null,
  editBars: null,
  editFrom: null,
  editTo: null,
  ...over,
});

describe("ruleBasedSuggestions", () => {
  it("lands A's vocal on B's drop, teases it in the build, and suggests club edits", () => {
    const s = ruleBasedSuggestions(input);
    expect(s[0]).toMatchObject({ kind: "pair", vocalStart: 4, bars: 8, landing: 16 });
    expect(s[0].title).toBe("Drop A's vocal (bars 5–12) on bar 17 of B");
    expect(s[1]).toMatchObject({ kind: "pair", vocalStart: 4, bars: 4, landing: 8 });
    expect(s).toContainEqual(
      expect.objectContaining({ kind: "edit", track: "a", edit: { kind: "drum-intro", bars: 16, from: 0 } })
    );
    expect(s).toContainEqual(
      expect.objectContaining({ kind: "edit", track: "b", edit: { kind: "cut", from: 40, to: 56 } })
    );
    expect(s.length).toBeLessThanOrEqual(5);
  });

  it("sizes the vocal to what's left of B after its drop, at double time too", () => {
    const lateDrop: AssistInput = {
      a: { ...input.a, bpm: 70 },
      b: {
        ...input.b,
        bpm: 140,
        sections: [
          { label: "intro", start: 0, bars: 56, vocals: false, drums: true },
          { label: "drop", start: 56, bars: 8, vocals: false, drums: true },
        ],
      },
    };
    // 8 bars of B are left; at double time each bar of A covers 2 of B, so 4 bars of A fit.
    const pair = ruleBasedSuggestions(lateDrop).find((s) => s.kind === "pair");
    expect(pair).toMatchObject({ vocalStart: 4, bars: 4, landing: 56 });
    expect(validateSuggestions({ suggestions: [raw({ vocalStart: 4, bars: 4, landing: 56 })] }, lateDrop)).toHaveLength(1);
  });

  it("suggests no tease longer than A's vocal, and no drum intro that would loop past the end", () => {
    const short: AssistInput = {
      a: {
        ...input.a,
        bars: 64,
        sections: [
          { label: "groove", start: 0, bars: 61, vocals: false, drums: false },
          { label: "outro", start: 61, bars: 3, vocals: true, drums: true }, // the only vocal: 3 bars, at the very end
        ],
      },
      b: input.b,
    };
    const out = ruleBasedSuggestions(short);
    expect(out.filter((s) => s.kind === "pair").map((s) => s.kind === "pair" && s.bars)).toEqual([3]); // no 4-bar tease
    // A's first drums start at bar 62 of 64: a 4-bar drum loop doesn't fit, so no drum intro for A.
    expect(out.some((s) => s.kind === "edit" && s.track === "a" && s.edit.kind === "drum-intro")).toBe(false);
    expect(
      validateSuggestions({ suggestions: [raw({ kind: "edit", track: "b", edit: "drum-intro", editBars: 16, editFrom: 61 })] }, input)
    ).toEqual([]);
  });

  it("copes with a track that has no vocal section", () => {
    const noVocal = { ...input, a: { ...input.a, sections: input.a.sections.map((x) => ({ ...x, vocals: false })) } };
    expect(ruleBasedSuggestions(noVocal)[0]).toMatchObject({ kind: "pair", vocalStart: 4, landing: 16 });
  });
});

describe("validateSuggestions", () => {
  it("keeps pairs and edits that fit the tracks", () => {
    const out = validateSuggestions(
      {
        suggestions: [
          raw({ vocalStart: 4, bars: 8, landing: 16 }),
          raw({ kind: "edit", track: "b", edit: "cut", editFrom: 40, editTo: 56 }),
          raw({ kind: "edit", track: "a", edit: "extend-outro", editBars: 16 }),
          raw({ kind: "edit", track: "b", edit: "drum-intro", editBars: 16, editFrom: 16 }),
        ],
      },
      input
    );
    expect(out.map((s) => s.kind)).toEqual(["pair", "edit", "edit", "edit"]);
    expect(out[1]).toMatchObject({ edit: { kind: "cut", from: 40, to: 56 } });
  });

  it("drops anything that points outside the tracks or is malformed", () => {
    const out = validateSuggestions(
      {
        suggestions: [
          raw({ vocalStart: 12, bars: 8, landing: 16 }), // runs past A's 16 bars
          raw({ vocalStart: 0, bars: 8, landing: 64 }), // B has bars 0–63
          raw({ kind: "edit", track: "b", edit: "cut", editFrom: 50, editTo: 40 }),
          raw({ kind: "edit", track: "b", edit: "extend-intro", editBars: 500 }),
          raw({ kind: "edit", track: null, edit: "extend-intro", editBars: 8 }),
          { kind: "pair" },
          "nonsense",
        ],
      },
      input
    );
    expect(out).toEqual([]);
    expect(validateSuggestions({ nope: [] }, input)).toEqual([]);
  });

  it("drops a pair whose vocal would run past B's end, counting double and half time", () => {
    const fits = (over: Record<string, unknown>, tracks = input) => validateSuggestions({ suggestions: [raw(over)] }, tracks).length === 1;
    // Straight time: 8 bars of A cover 8 bars of B.
    expect(fits({ vocalStart: 4, bars: 8, landing: 56 })).toBe(true);
    expect(fits({ vocalStart: 4, bars: 8, landing: 60 })).toBe(false); // lands inside B, ends 4 bars past it
    // A at 70 BPM on B at 140 is counted at double time: 8 bars of A cover 16 of B.
    const double = { ...input, a: { ...input.a, bpm: 70 }, b: { ...input.b, bpm: 140 } };
    expect(fits({ vocalStart: 4, bars: 8, landing: 48 }, double)).toBe(true);
    expect(fits({ vocalStart: 4, bars: 8, landing: 56 }, double)).toBe(false);
    // A at 140 on B at 70, half time: 8 bars of A cover 4 of B.
    const half = { ...input, a: { ...input.a, bpm: 140 }, b: { ...input.b, bpm: 70 } };
    expect(fits({ vocalStart: 4, bars: 8, landing: 60 }, half)).toBe(true);
  });
});

describe("POST /api/studio/suggest", () => {
  const post = async (body: unknown, headers: Record<string, string> = {}) => {
    const { POST } = await import("@/app/api/studio/suggest/route");
    const res = await POST(new Request("http://x/api/studio/suggest", { method: "POST", body: JSON.stringify(body), headers }));
    return { status: res.status, json: await res.json() };
  };

  beforeEach(() => {
    vi.resetModules();
    create.mockReset();
    counter.rpc = null;
    vi.stubEnv("MOCK_APIS", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects input that isn't track structure", async () => {
    expect((await post({ a: { title: "x" } })).status).toBe(400);
  });

  it("answers with rules in mock mode and without a key, never calling Claude", async () => {
    vi.stubEnv("MOCK_APIS", "1");
    expect((await post(input)).json.source).toBe("rules");
    vi.stubEnv("MOCK_APIS", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await post(input)).json.source).toBe("rules");
    expect(create).not.toHaveBeenCalled();
  });

  it("asks Claude for structured suggestions and validates them", async () => {
    create.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ suggestions: [raw({ vocalStart: 4, bars: 8, landing: 16 })] }) }],
    });
    const { json } = await post(input);
    expect(json).toEqual({ source: "claude", suggestions: [expect.objectContaining({ landing: 16 })] });
    const request = create.mock.calls[0][0];
    expect(request).toMatchObject({
      model: "claude-opus-5-5",
      fallbacks: "default",
      betas: ["server-side-fallback-2026-07-01"],
      output_config: { format: { type: "json_schema" } },
    });
    expect(JSON.parse(request.messages[0].content)).toEqual(input);
  });

  it("sends Claude the structure only: titles and artists from a file's tags never leave the server", async () => {
    create.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ suggestions: [raw({ vocalStart: 4, bars: 8, landing: 16 })] }) }],
    });
    const tagged = {
      a: { ...input.a, title: "Unreleased Dubplate (final v3)", artist: "Someone Private" },
      b: { ...input.b, title: "Night Ferry", artist: "Studio Fixture" },
    };
    expect((await post(tagged)).json.source).toBe("claude");
    const sent = create.mock.calls[0][0].messages[0].content as string;
    expect(JSON.parse(sent)).toEqual(input);
    expect(sent).not.toMatch(/Dubplate|Someone Private|Night Ferry|Studio Fixture/);
  });

  it("falls back to rules on a refusal or an API error", async () => {
    create.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    expect((await post(input)).json).toMatchObject({ source: "rules", note: expect.any(String) });
    create.mockRejectedValueOnce(new Error("network"));
    expect((await post(input)).json).toMatchObject({ source: "rules", note: expect.any(String) });
  });

  it("stops calling Claude past the per-visitor daily cap", async () => {
    vi.stubEnv("STUDIO_ASSIST_DAILY_LIMIT", "2");
    create.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ suggestions: [raw({ vocalStart: 4, bars: 8, landing: 16 })] }) }],
    });
    const headers = { "x-client-id": "visitor-1" };
    const { POST } = await import("@/app/api/studio/suggest/route");
    const call = () => POST(new Request("http://x", { method: "POST", body: JSON.stringify(input), headers })).then((r) => r.json());
    expect((await call()).source).toBe("claude");
    expect((await call()).source).toBe("claude");
    expect(await call()).toMatchObject({ source: "rules", note: expect.stringContaining("paused") });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("counts Claude calls on the shared counter, so the caps hold across server instances", async () => {
    create.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ suggestions: [raw({ vocalStart: 4, bars: 8, landing: 16 })] }) }],
    });
    const taken: { name: string; args: Record<string, unknown> }[] = [];
    counter.rpc = async (name, args) => {
      taken.push({ name, args });
      // The site-wide cap is already spent today, on other instances.
      return { data: args.p_scope !== "studio-assist", error: null };
    };
    const { json } = await post(input, { "x-client-id": "6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f" });
    expect(json).toMatchObject({ source: "rules", note: expect.stringContaining("paused") });
    expect(create).not.toHaveBeenCalled();
    expect(taken.map((t) => t.name)).toEqual(["recs_ai_take_run", "recs_ai_take_run"]);
    expect(taken.map((t) => t.args.p_scope)).toEqual([expect.stringMatching(/^studio-assist:[0-9a-f]{32}$/), "studio-assist"]);
    expect(taken.map((t) => t.args.p_cap)).toEqual([20, 500]);
  });

  it("keeps Claude off on Vercel when the shared counter is missing", async () => {
    vi.stubEnv("VERCEL", "1");
    expect((await post(input)).json).toMatchObject({ source: "rules", note: expect.stringContaining("paused") });
    expect(create).not.toHaveBeenCalled();
  });
});
