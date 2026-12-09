import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildGigFeed } from "@/lib/gig-feed/feed";
import { EXAMPLE_FEED, lovablePrompt, PROMPT_PLACEHOLDERS } from "@/lib/gig-feed/lovable-prompt";

const doc = readFileSync("docs/DJ_SITE_SYNC.md", "utf8");

describe("Lovable prompt", () => {
  it("is in docs/DJ_SITE_SYNC.md word for word, with placeholders", () => {
    expect(doc).toContain(`\`\`\`text\n${lovablePrompt(PROMPT_PLACEHOLDERS)}\n\`\`\``);
    expect(doc).toContain(`\`\`\`json\n${JSON.stringify(EXAMPLE_FEED, null, 2)}\n\`\`\``);
  });

  it("fills in the visitor's URLs", () => {
    const prompt = lovablePrompt({ jsonUrl: "https://x.test/feeds/t/gigs.json", icalUrl: "https://x.test/feeds/t/gigs.ics" });
    expect(prompt).toContain("\nhttps://x.test/feeds/t/gigs.json\n");
    expect(prompt).toContain("\nhttps://x.test/feeds/t/gigs.ics\n");
    expect(prompt).not.toContain("<FEED_");
  });

  it("shows Lovable the real shape of the feed", () => {
    const real = buildGigFeed(
      [
        {
          gig: { id: "g", name: "n", gig_date: "2026-12-11", start_time: "22:00", end_time: "02:00", timezone: "UTC", mix_url: null, updated_at: "u" },
          publication: { venue: null, show_times: true, flyer_url: null, tracklist_url: null, updated_at: "u" },
          sharedTracklistUrl: null,
        },
      ],
      { title: "t", icalUrl: "i", now: new Date("2026-12-01T00:00:00Z") }
    );
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(EXAMPLE_FEED)).toEqual(keys(real));
    for (const gig of [...EXAMPLE_FEED.upcoming, ...EXAMPLE_FEED.past]) expect(keys(gig)).toEqual(keys(real.upcoming[0]));
  });
});
