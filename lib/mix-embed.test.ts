import { describe, expect, it } from "vitest";
import { mixEmbed, mixUrlSchema } from "@/lib/mix-embed";

describe("mixEmbed", () => {
  it("SoundCloud tracks and sets → the official widget, canonical link", () => {
    const track = mixEmbed(" https://m.soundcloud.com/dj-kyn/sunset-terrace?si=abc#t=1 ");
    expect(track).toMatchObject({ provider: "soundcloud", url: "https://soundcloud.com/dj-kyn/sunset-terrace", height: 166 });
    const embed = new URL(track!.embed_url);
    expect(embed.origin + embed.pathname).toBe("https://w.soundcloud.com/player/");
    expect(embed.searchParams.get("url")).toBe("https://soundcloud.com/dj-kyn/sunset-terrace");
    expect(embed.searchParams.get("auto_play")).toBe("false");
    expect(mixEmbed("https://www.soundcloud.com/dj-kyn/sets/halloween")?.url).toBe("https://soundcloud.com/dj-kyn/sets/halloween");
  });

  it("Mixcloud shows → the official player widget", () => {
    const show = mixEmbed("https://www.mixcloud.com/djkyn/garage-nation-warm-up/");
    expect(show).toMatchObject({ provider: "mixcloud", url: "https://www.mixcloud.com/djkyn/garage-nation-warm-up/", height: 120 });
    const embed = new URL(show!.embed_url);
    expect(embed.origin + embed.pathname).toBe("https://player-widget.mixcloud.com/widget/iframe/");
    expect(embed.searchParams.get("feed")).toBe("/djkyn/garage-nation-warm-up/");
    expect(mixEmbed("https://mixcloud.com/djkyn/show")?.url).toBe("https://www.mixcloud.com/djkyn/show/");
  });

  it.each([
    ["http (not https)", "http://soundcloud.com/dj/set"],
    ["another host", "https://soundcloud.com.evil.example/dj/set"],
    ["a lookalike host", "https://evilsoundcloud.com/dj/set"],
    ["the short-link host", "https://on.soundcloud.com/AbCd"],
    ["the widget itself", "https://w.soundcloud.com/player/?url=x"],
    ["credentials", "https://user:pw@soundcloud.com/dj/set"],
    ["a port", "https://soundcloud.com:8443/dj/set"],
    ["a profile, not a track", "https://soundcloud.com/dj-kyn"],
    ["a deep SoundCloud path", "https://soundcloud.com/dj/likes/x"],
    ["a Mixcloud profile", "https://www.mixcloud.com/djkyn/"],
    ["a deep Mixcloud path", "https://www.mixcloud.com/djkyn/show/extra/"],
    ["javascript", "javascript:alert(1)"],
    ["junk", "not a url"],
    ["empty", ""],
  ])("rejects %s", (_label, url) => {
    expect(mixEmbed(url)).toBeNull();
  });

  it("an encoded character stays inside the player's url parameter", () => {
    expect(new URL(mixEmbed("https://soundcloud.com/dj/set%22x")!.embed_url).searchParams.get("url")).toBe("https://soundcloud.com/dj/set%22x");
  });

  it("mixUrlSchema: empty clears, a good link is stored canonical, anything else is a validation error", () => {
    expect(mixUrlSchema.parse("  ")).toBeNull();
    expect(mixUrlSchema.parse(null)).toBeNull();
    expect(mixUrlSchema.parse("https://m.soundcloud.com/dj/set")).toBe("https://soundcloud.com/dj/set");
    expect(mixUrlSchema.safeParse("https://youtube.com/watch?v=1").success).toBe(false);
  });
});
