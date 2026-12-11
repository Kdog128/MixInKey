import { describe, expect, it } from "vitest";
import { BACKUP_TABLES } from "@/lib/backup/format";
import { accountReturnMessage, CLAIM_TABLES, claimPreviewSchema, claimResultSchema, claimStep, claimTableLabel, countsSummary, countsTotal, otherTables, type ClaimPreview } from "@/lib/account/model";

const ME = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const preview = (over: Partial<ClaimPreview>): ClaimPreview => ({ canonical_client_id: null, claim: null, device: null, account: null, ...over });

describe("CLAIM_TABLES", () => {
  it("covers every backed-up table plus share links and research jobs", () => {
    expect(CLAIM_TABLES).toEqual([...BACKUP_TABLES, "share_tokens", "research_runs", "festival_lookups"]);
  });
});

describe("claimStep", () => {
  it("offers the first claim when the account has no data yet", () => {
    expect(claimStep(preview({ device: { gigs: 2 } }), ME)).toEqual({ kind: "claim", device: { gigs: 2 } });
  });
  it("is linked when this browser already uses the account's id", () => {
    expect(claimStep(preview({ canonical_client_id: ME, claim: { mine: true, mode: "claim", canonical_client_id: ME, claimed_at: "t" }, account: { gigs: 3 } }), ME)).toEqual({
      kind: "linked",
      account: { gigs: 3 },
    });
  });
  it("lets a second device choose when both sides have data, and just adopt when this device has none", () => {
    expect(claimStep(preview({ canonical_client_id: ACCOUNT, device: { favorites: 1 }, account: { gigs: 3 } }), ME)).toEqual({
      kind: "choose",
      device: { favorites: 1 },
      account: { gigs: 3 },
      canonical: ACCOUNT,
    });
    expect(claimStep(preview({ canonical_client_id: ACCOUNT, device: { share_tokens: 1 }, account: { gigs: 3 } }), ME)).toEqual({ kind: "adopt", account: { gigs: 3 }, canonical: ACCOUNT });
    // A device with only venues (or a public feed) has data to merge: it's a choice, not an adopt.
    expect(claimStep(preview({ canonical_client_id: ACCOUNT, device: { venues: 1 }, account: { gigs: 3 } }), ME)).toMatchObject({ kind: "choose" });
  });
  it("switches a merged device to the canonical id, and reports another account's claim", () => {
    expect(claimStep(preview({ canonical_client_id: ACCOUNT, claim: { mine: true, mode: "merge", canonical_client_id: ACCOUNT, claimed_at: "t" } }), ME)).toEqual({
      kind: "merged",
      canonical: ACCOUNT,
    });
    expect(claimStep(preview({ claim: { mine: false } }), ME)).toEqual({ kind: "taken" });
  });
});

describe("countsSummary / countsTotal", () => {
  it("names the tables a DJ recognises, non-zero only", () => {
    expect(countsSummary({ gigs: 3, setlists: 1, gig_pool_tracks: 41, favorites: 0, taste_profiles: 1 })).toBe("3 gigs, 1 set, 41 pool tracks and your taste profile");
    expect(countsSummary({ favorites: 1 })).toBe("1 favorite");
    expect(countsSummary({})).toBe("nothing yet");
    expect(countsSummary(null)).toBe("nothing yet");
  });
  it("counts the DJ's rows, not share links, research jobs or festival lookups", () => {
    expect(countsTotal({ gigs: 1, setlist_tracks: 4, share_tokens: 2, research_runs: 3, festival_lookups: 1 })).toBe(5);
  });
  it("counts tables beyond the backup's (the public feed, mashups, any later one) and names them; venues sit with the gigs", () => {
    expect(countsTotal({ venues: 2, gig_feeds: 1, share_tokens: 4 })).toBe(3);
    expect(otherTables({ gigs: 1, venues: 2, mashup_ideas: 1, gig_feeds: 0, share_tokens: 3, new_table: 1 })).toEqual(["mashup_ideas", "new_table"]);
    expect(countsSummary({ gigs: 1, venues: 2, mashup_ideas: 1 })).toBe("1 gig, 2 venues and 1 mashup idea");
    expect(claimTableLabel("venues")).toEqual(["venue", "venues"]);
    expect(claimTableLabel("gig_publications")).toEqual(["gig on your public feed", "gigs on your public feed"]);
    expect(claimTableLabel("new_table")).toEqual(["new table", "new table"]);
  });
});

describe("schemas", () => {
  it("parse every claim answer", () => {
    const done = { status: "claimed", mode: "claim", canonical_client_id: ME, moved: { gigs: "2" }, kept: {}, claimed_at: "2026-12-09T15:00:00Z" };
    expect(claimResultSchema.parse(done)).toMatchObject({ status: "claimed", moved: { gigs: 2 } });
    expect(claimResultSchema.parse({ status: "needs_merge", canonical_client_id: ACCOUNT })).toEqual({ status: "needs_merge", canonical_client_id: ACCOUNT });
    expect(claimResultSchema.parse({ status: "taken" })).toEqual({ status: "taken" });
    expect(() => claimResultSchema.parse({ status: "stolen" })).toThrow();
    expect(claimPreviewSchema.parse({ canonical_client_id: null, claim: { mine: false }, device: null, account: null }).claim).toEqual({ mine: false });
  });
});

describe("accountReturnMessage", () => {
  it("explains each callback outcome and ignores anything else", () => {
    expect(accountReturnMessage("signed_in")?.title).toBe("Signed in");
    expect(accountReturnMessage("state")?.variant).toBe("destructive");
    expect(accountReturnMessage("weird")).toBeNull();
  });
});
