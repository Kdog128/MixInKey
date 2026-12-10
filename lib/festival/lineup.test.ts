import { describe, expect, it } from "vitest";
import { ampersandSides, MAX_ACTS, parseAct, parseLineup } from "@/lib/festival/lineup";

const names = (text: string) => parseLineup(text).acts.map((a) => a.name);

describe("parseLineup", () => {
  it("splits on new lines, commas, semicolons, bullets, pipes, spaced slashes and dashes", () => {
    expect(names("Amani Sol\nKayla Strand, Dex Carrow; Shy Margate • Rina Okoro | Mo Bassington / Zuri Nkosana – Lagos Lowlight")).toEqual([
      "Amani Sol", "Kayla Strand", "Dex Carrow", "Shy Margate", "Rina Okoro", "Mo Bassington", "Zuri Nkosana", "Lagos Lowlight",
    ]);
  });

  it("splits b2b, b3b, vs and lower-case x into the artists who play, keeping the billing", () => {
    const { acts } = parseLineup("Amani Sol b2b Zuri Nkosana\nDEX CARROW B2B SHY MARGATE\nKito Reyes vs. Ezra Holm\nGloria Starling x Paloma Ferro\nMalcolm X\nA b3b B b3b C");
    expect(acts.map((a) => a.artists)).toEqual([
      ["Amani Sol", "Zuri Nkosana"],
      ["DEX CARROW", "SHY MARGATE"],
      ["Kito Reyes", "Ezra Holm"],
      ["Gloria Starling", "Paloma Ferro"],
      ["Malcolm X"],
      ["A", "B", "C"],
    ]);
    expect(acts[0].name).toBe("Amani Sol b2b Zuri Nkosana");
  });

  it("keeps & billings whole (duos, & Friends) and offers the sides for scoring", () => {
    const { acts } = parseLineup("Tiller & Rook\nKayla Strand & Friends\nHollis & Grey b2b Felix Ambrose");
    expect(acts.map((a) => a.artists)).toEqual([["Tiller & Rook"], ["Kayla Strand & Friends"], ["Hollis & Grey", "Felix Ambrose"]]);
    expect(ampersandSides("Kayla Strand & Friends")).toEqual(["Kayla Strand"]);
    expect(ampersandSides("Tiller & Rook")).toEqual(["Tiller", "Rook"]);
    expect(ampersandSides("Special Guests & Friends")).toEqual([]);
    expect(ampersandSides("Amani Sol")).toEqual([]);
  });

  it("reads day and stage headers and set times instead of turning them into acts", () => {
    const { acts } = parseLineup(`GOLDEN HOUR WEEKENDER 2026 — LINE-UP
FRIDAY 12 JULY
Main Stage
22:00–23:30 Amani Sol
23:30 - 01:00  Kayla Strand (live)
Garden Tent: Dex Carrow, Shy Margate [UK]
Saturday
Stage 2
10pm Rina Okoro
Mo Bassington 11:30 PM
+ many more
TBA`);
    expect(acts.map((a) => [a.name, a.day, a.stage])).toEqual([
      ["Amani Sol", "Friday 12 July", "Main Stage"],
      ["Kayla Strand", "Friday 12 July", "Main Stage"],
      ["Dex Carrow", "Friday 12 July", "Garden Tent"],
      ["Shy Margate", "Friday 12 July", "Garden Tent"],
      ["Rina Okoro", "Saturday", "Stage 2"],
      ["Mo Bassington", "Saturday", "Stage 2"],
    ]);
  });

  it("strips numbering, bracketed notes, set notes and presents", () => {
    expect(names("1. Amani Sol (DJ set)\n2) Kayla Strand - live\nDex Carrow all night long\nZuri Nkosana presents Umoya\nRina Okoro (b2b Mo Bassington)")).toEqual([
      "Amani Sol", "Kayla Strand", "Dex Carrow", "Zuri Nkosana presents Umoya", "Rina Okoro b2b Mo Bassington",
    ]);
    expect(parseAct("Zuri Nkosana presents Umoya")?.artists).toEqual(["Zuri Nkosana"]);
    expect(parseAct("Rina Okoro (b2b Mo Bassington)")?.artists).toEqual(["Rina Okoro", "Mo Bassington"]);
  });

  it("reads numeric date lines as day headers, so acts after them don't keep the previous day and stage", () => {
    const acts = parseLineup("Friday\nMain Stage\nDex Carrow\n12/07/2026\nKayla Strand\n2026-07-12 — Garden\nNova Reyes\nSAT 12.07.\nEzra Holm").acts;
    expect(acts.map((a) => [a.name, a.day, a.stage])).toEqual([
      ["Dex Carrow", "Friday", "Main Stage"],
      ["Kayla Strand", "12/07/2026", null],
      ["Nova Reyes", "2026-07-12", "Garden"],
      ["Ezra Holm", "Sat 12.07.", null],
    ]);
  });

  it("reads a numeric date with a stage on one line as a header, in either order and with dotted dates", () => {
    const acts = parseLineup(
      "Friday\nMain Stage\nDex Carrow\n12/07/2026 — Main Stage\nKayla Strand\n13.07. – Garden\nNova Reyes\nArena | 14/07\nEzra Holm\n15/07/2026 — Garden: Rina Okoro, Amani Sol"
    ).acts;
    expect(acts.map((a) => [a.name, a.day, a.stage])).toEqual([
      ["Dex Carrow", "Friday", "Main Stage"],
      ["Kayla Strand", "12/07/2026", "Main Stage"],
      ["Nova Reyes", "13.07.", "Garden"],
      ["Ezra Holm", "14/07", "Arena"],
      ["Rina Okoro", "15/07/2026", "Garden"],
      ["Amani Sol", "15/07/2026", "Garden"],
    ]);
    expect(parseLineup("Main Stage\nDex Carrow\n13.07. — Garden: Rina Okoro, Amani Sol\nNova Reyes").acts.map((a) => [a.name, a.day, a.stage])).toEqual([
      ["Dex Carrow", null, "Main Stage"],
      ["Rina Okoro", "13.07.", "Garden"],
      ["Amani Sol", "13.07.", "Garden"],
      ["Nova Reyes", "13.07.", "Garden"],
    ]);
    expect(parseLineup("Garden\nDex Carrow\n13.07.\nKayla Strand").acts.map((a) => [a.name, a.day, a.stage])).toEqual([
      ["Dex Carrow", null, "Garden"],
      ["Kayla Strand", "13.07.", null],
    ]);
    // An act with a dash and a date-like number stays an act.
    expect(parseLineup("Dex Carrow — 2 Step Sessions").acts.map((a) => a.name)).toEqual(["Dex Carrow", "2 Step Sessions"]);
  });

  it("strips a bare trailing 'live' like ' - live' and '(live)'", () => {
    expect(parseLineup("Bicep live\nKayla Strand LIVE\nDex Carrow (live)").acts.map((a) => a.name)).toEqual(["Bicep", "Kayla Strand", "Dex Carrow"]);
  });

  it("doesn't split inside brackets: '(live, UK)' is a note, not another act", () => {
    expect(parseLineup("Bicep (live, UK), Floating Points; Kayla Strand [DJ set | AUS]").acts.map((a) => a.name)).toEqual(["Bicep", "Floating Points", "Kayla Strand"]);
    expect(parseLineup("Rina Okoro (b2b Mo Bassington), Dex Carrow").acts.map((a) => a.artists)).toEqual([["Rina Okoro", "Mo Bassington"], ["Dex Carrow"]]);
  });

  it("keeps distinct non-Latin acts (they used to fold to the same empty key)", () => {
    expect(parseLineup("山田太郎\n田中花子\nМурат Насыров\n山田太郎").acts.map((a) => a.name)).toEqual(["山田太郎", "田中花子", "Мурат Насыров"]);
  });

  it("keeps numbers that are part of a name", () => {
    expect(names("Hot Since 82\n808 State\nSub Focus")).toEqual(["Hot Since 82", "808 State", "Sub Focus"]);
  });

  it("dedupes case-, accent- and punctuation-insensitively, first billing wins", () => {
    const { acts } = parseLineup("Chloé Caillet\nCHLOE CAILLET\nchloe caillet!\nKayla Strand");
    expect(acts.map((a) => a.name)).toEqual(["Chloé Caillet", "Kayla Strand"]);
  });

  it(`keeps at most ${MAX_ACTS} acts and counts the rest`, () => {
    const lineup = parseLineup(Array.from({ length: MAX_ACTS + 7 }, (_, i) => `Artist ${String.fromCharCode(65 + (i % 26))}${Math.floor(i / 26)}`).join("\n"));
    expect(lineup.acts).toHaveLength(MAX_ACTS);
    expect(lineup.truncated).toBe(7);
  });

  it("answers nothing for empty or header-only text", () => {
    expect(parseLineup("")).toEqual({ acts: [], truncated: 0 });
    expect(parseLineup("FRIDAY\nMain Stage\n22:00\nLine-up\n...")).toEqual({ acts: [], truncated: 0 });
  });
});
