import { describe, expect, it } from "vitest";
import { visitorAfterSignOut } from "@/lib/account/client";

const GUEST = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";

describe("visitorAfterSignOut", () => {
  it("goes back to the guest id saved when the browser adopted the account's data", () => {
    expect(visitorAfterSignOut(GUEST, ACCOUNT, false)).toBe(GUEST);
  });
  it("keeps the current id when it's still an unclaimed guest (signed in, never claimed)", () => {
    expect(visitorAfterSignOut(null, GUEST, true)).toBe(GUEST);
  });
  it("starts a fresh guest when the current id belongs to the account", () => {
    expect(visitorAfterSignOut(null, ACCOUNT, false)).toBeNull();
  });
});
