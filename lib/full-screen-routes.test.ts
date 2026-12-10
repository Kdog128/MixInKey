import { describe, expect, it } from "vitest";
import { isFullScreenPath } from "@/lib/full-screen-routes";

describe("isFullScreenPath", () => {
  it("covers the guest pages and crowd screens", () => {
    for (const path of ["/request/abc123", "/party/abc123", "/crowd/abc123", "/perform/crowd", "/perform/crowd?link=x"]) {
      expect(isFullScreenPath(path), path).toBe(true);
    }
  });

  it("leaves every app page alone, including Perform itself", () => {
    for (const path of ["/", "/perform", "/gigs", "/gigs/abc/review", "/setlist", "/requests", "/party", "/crowded"]) {
      expect(isFullScreenPath(path), path).toBe(false);
    }
  });
});
