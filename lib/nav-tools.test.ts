import { describe, expect, it } from "vitest";
import { NAV_TOOLS_COOKIE, navToolsCookie, navToolsOpen } from "@/lib/nav-tools";

describe("nav tools cookie", () => {
  it("is open unless the visitor closed it", () => {
    expect(navToolsOpen(undefined)).toBe(true);
    expect(navToolsOpen("open")).toBe(true);
    expect(navToolsOpen("garbage")).toBe(true);
    expect(navToolsOpen("closed")).toBe(false);
  });

  it("round-trips through the cookie it writes", () => {
    for (const open of [true, false]) {
      const [pair] = navToolsCookie(open).split(";");
      const [name, value] = pair.split("=");
      expect(name).toBe(NAV_TOOLS_COOKIE);
      expect(navToolsOpen(value)).toBe(open);
    }
    expect(navToolsCookie(false)).toMatch(/path=\/; max-age=\d+; samesite=lax$/);
  });
});
