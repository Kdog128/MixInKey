import { describe, expect, it } from "vitest";
import { checkText, isClean, normalizeForFilter } from "@/lib/requests/profanity";

describe("profanity filter", () => {
  it("passes ordinary names, messages and the classic false positives", () => {
    for (const text of [
      "Sam",
      "Birthday girl Ana!",
      "Play something for the class of 2026",
      "Greetings from Scunthorpe",
      "Assassin's Creed fan",
      "as long as it's garage",
      "Pass the bass, more glass",
      "Cocktail hour vibes",
      "Dickens and Sussex",
      "Shiitake mushroom",
      "Spice Girls please",
      "Live from Niger",
      "Hancock Park",
      null,
      "",
    ]) {
      expect(checkText(text), String(text)).toBeNull();
    }
  });

  it("catches swearing, stretched, leetspeak, accented, spelled out and run together", () => {
    for (const text of ["fuck this", "FUUUCK", "sh1t", "a$$hole", "@ss", "b!tch please", "f.u.c.k", "f u c k", "fùck", "fuckyou", "motherfuckinggg", "you're a dickhead", "fvck"]) {
      expect(checkText(text), text).toBe("profanity");
    }
  });

  it("ranks slurs above swearing, and finds them disguised too", () => {
    expect(checkText("n1gg3r")).toBe("slur");
    expect(checkText("shit f@gg0t")).toBe("slur");
    expect(checkText("xxfaggotxx")).toBe("slur");
    expect(checkText("r e t a r d")).toBe("slur");
  });

  it("lets a track's own title swear (the DJ decides) but never carry a slur", () => {
    expect(isClean("Bitch Better Have My Money", { strict: false })).toBe(true);
    expect(isClean("Bitch Better Have My Money")).toBe(false);
    expect(isClean("chink in the armor", { strict: false })).toBe(false);
    expect(isClean("Sweet Disposition", { strict: false })).toBe(true);
  });

  it("reads punctuation at the end of a word as punctuation, not as a look-alike letter", () => {
    expect(checkText("fag!")).toBe("slur");
    expect(checkText("you fag!!")).toBe("slur");
    for (const text of ["shit!", "bitch!!", "what the fuck?!", "asshole+", "dick|"]) expect(checkText(text), text).toBe("profanity");
    expect(checkText("b!tch please")).toBe("profanity");
  });

  it("doesn't read ordinary words that start with a short slur as slurs", () => {
    for (const text of ["Spicy", "Hot & Spicy", "Spices", "Spiced Rum", "Mr. Spicer", "gooky", "Fagin's Twist"]) {
      expect(checkText(text), text).toBeNull();
      expect(isClean(text, { strict: false }), text).toBe(true);
    }
    expect(checkText("spics")).toBe("slur");
    expect(checkText("gooks")).toBe("slur");
  });

  it("normalizes case, accents and look-alikes without squeezing", () => {
    expect(normalizeForFilter("ÉLÈVE 4ll $33")).toBe("eleve all see");
  });
});
