import { describe, expect, it } from "vitest";
import { hasLinks, keepLinkOuts, linkIndex, linkOut, trackLinks } from "@/lib/track-links";

describe("linkOut", () => {
  it.each([
    ["https://soundcloud.com/amani-sol/umoya", "soundcloud", "https://soundcloud.com/amani-sol/umoya"],
    ["https://www.soundcloud.com/amani-sol/umoya", "soundcloud", "https://www.soundcloud.com/amani-sol/umoya"],
    ["https://m.soundcloud.com/amani-sol/umoya", "soundcloud", "https://m.soundcloud.com/amani-sol/umoya"],
    ["https://on.soundcloud.com/AbC123", "soundcloud", "https://on.soundcloud.com/AbC123"],
    ["https://hypeddit.com/amanisol/umoya", "hypeddit", "https://hypeddit.com/amanisol/umoya"],
    ["https://www.hypeddit.com/track/a1b2c3", "hypeddit", "https://www.hypeddit.com/track/a1b2c3"],
  ])("accepts %s", (raw, service, url) => {
    expect(linkOut(raw)).toEqual({ service, url });
  });

  it("normalizes: https, lower-case host, no fragment, trimmed, query kept", () => {
    expect(linkOut("  http://SoundCloud.com/a/b?in=sets/x#t=1:02  ")).toEqual({ service: "soundcloud", url: "https://soundcloud.com/a/b?in=sets/x" });
    expect(linkOut("http://hypeddit.com:80/a/b")?.url).toBe("https://hypeddit.com/a/b");
    expect(linkOut("https://soundcloud.com:443/a/b")?.url).toBe("https://soundcloud.com/a/b");
  });

  it.each([
    "https://soundcloud.com.evil.io/a/b",
    "https://evilsoundcloud.com/a/b",
    "https://soundcloud.co/a/b",
    "https://api.soundcloud.com/tracks/1",
    "https://hypeddit.com.evil.io/a",
    "https://fakehypeddit.com/a",
    "https://soundcloud.com@evil.io/a/b",
    "https://user:pass@soundcloud.com/a/b",
    "https://evil.io\\@soundcloud.com/a",
    "https://evil.io/soundcloud.com/a/b",
    "https://soundcloud.com%2eevil.io/a",
    "https://soundcloud.com./a/b",
    "https://soundcloud.com:8443/a/b",
    "javascript:alert(1)//soundcloud.com/a",
    "data:text/html,soundcloud.com",
    "ftp://soundcloud.com/a/b",
    "//soundcloud.com/a/b",
    "soundcloud.com/a/b",
    "https://soundcloud.com",
    "https://soundcloud.com/",
    "https://hypeddit.com//",
    "",
    "   ",
  ])("rejects %s", (raw) => {
    expect(linkOut(raw)).toBeNull();
  });

  it("rejects non-strings and very long URLs", () => {
    expect(linkOut(null)).toBeNull();
    expect(linkOut(42)).toBeNull();
    expect(linkOut({ url: "https://soundcloud.com/a/b" })).toBeNull();
    expect(linkOut(`https://soundcloud.com/${"a".repeat(600)}`)).toBeNull();
  });

  it("doesn't treat inherited object keys as hosts", () => {
    expect(linkOut("https://constructor/a")).toBeNull();
    expect(linkOut("https://__proto__/a")).toBeNull();
  });
});

describe("trackLinks", () => {
  it("takes the first SoundCloud and Hypeddit page among web and provider sources", () => {
    const sources = [
      { kind: "web", label: "Beatport", url: "https://www.beatport.com/track/umoya/1" },
      { kind: "web", label: "SoundCloud", url: "http://soundcloud.com/amani-sol/umoya#x" },
      { kind: "web", label: "SoundCloud", url: "https://soundcloud.com/amani-sol/umoya-2" },
      { kind: "web", label: "Hypeddit", url: "https://hypeddit.com/amanisol/umoya" },
      { kind: "provider", label: "reccobeats", bpm: 122 },
    ];
    expect(trackLinks(sources)).toEqual({ soundcloud: "https://soundcloud.com/amani-sol/umoya", hypeddit: "https://hypeddit.com/amanisol/umoya" });
  });

  it("goes by the URL, not the label", () => {
    expect(trackLinks([{ label: "SoundCloud", url: "https://evil.io/x" }, { label: "Web", url: "https://hypeddit.com/a/b" }])).toEqual({ hypeddit: "https://hypeddit.com/a/b" });
  });

  it("is empty for anything that isn't a list of sources", () => {
    expect(trackLinks(null)).toEqual({});
    expect(trackLinks("https://soundcloud.com/a/b")).toEqual({});
    expect(trackLinks([null, 1, "x", { url: 5 }])).toEqual({});
  });
});

describe("hasLinks", () => {
  it("is true when either service has a page", () => {
    expect(hasLinks({})).toBe(false);
    expect(hasLinks({ hypeddit: "https://hypeddit.com/a/b" })).toBe(true);
  });
});

describe("linkIndex", () => {
  it("maps Spotify ids to links, skipping rows without any; earlier rows win", () => {
    const index = linkIndex([
      { spotify_id: "a", sources: [{ url: "https://soundcloud.com/x/a" }] },
      { spotify_id: "b", sources: [{ url: "https://www.beatport.com/track/b/1" }] },
      { spotify_id: null, sources: [{ url: "https://soundcloud.com/x/n" }] },
      { spotify_id: "a", sources: [{ url: "https://hypeddit.com/x/a" }] },
    ]);
    expect([...index]).toEqual([["a", { soundcloud: "https://soundcloud.com/x/a" }]]);
  });
});

describe("keepLinkOuts", () => {
  const page = (label: string, url: string) => ({ label, url });
  const beatport = page("Beatport", "https://www.beatport.com/track/a/1");
  const trax = page("Traxsource", "https://www.traxsource.com/track/1/a");
  const discogs = page("Discogs", "https://www.discogs.com/release/1");
  const juno = page("Juno", "https://www.junodownload.com/products/a/1");
  const soundcloud = page("SoundCloud", "https://soundcloud.com/x/a");
  const hypeddit = page("Hypeddit", "https://hypeddit.com/x/a");

  it("keeps the order and the first pages when nothing needs saving", () => {
    expect(keepLinkOuts([beatport, trax, discogs, juno], 3)).toEqual([beatport, trax, discogs]);
    expect(keepLinkOuts([beatport, trax], 4)).toEqual([beatport, trax]);
  });

  it("keeps SoundCloud and Hypeddit pages that would be trimmed, in their place", () => {
    expect(keepLinkOuts([beatport, trax, discogs, juno, soundcloud, hypeddit], 4)).toEqual([beatport, trax, soundcloud, hypeddit]);
    expect(keepLinkOuts([soundcloud, beatport, trax, discogs, juno], 4)).toEqual([soundcloud, beatport, trax, discogs]);
  });

  it("keeps one page per service before trimming, then fills in order", () => {
    const second = page("SoundCloud", "https://soundcloud.com/x/b");
    expect(keepLinkOuts([beatport, trax, discogs, soundcloud, second], 3)).toEqual([beatport, trax, soundcloud]);
    expect(keepLinkOuts([soundcloud, second, hypeddit], 1)).toEqual([soundcloud]);
    expect(keepLinkOuts([beatport], 0)).toEqual([]);
  });
});
