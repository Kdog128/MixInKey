import { describe, expect, it, vi } from "vitest";
import { LINK_STILL_ON, supersededLink, turnOffShareLink } from "@/lib/share-link";

/** A share link's state as the DJ's screen keeps it, with the steps `turnOffShareLink` takes, in order. */
function screen() {
  const steps: string[] = [];
  const state = { status: "live", token: "tok_live_crowd_link_123456", error: null as string | null };
  return {
    steps,
    state,
    handlers: {
      onRevoked: () => {
        steps.push("forget");
        Object.assign(state, { status: "off", token: null, error: null });
      },
      onFailed: (error: string) => {
        steps.push("keep");
        state.error = error;
      },
    },
  };
}

describe("turnOffShareLink", () => {
  it("forgets the link only after the server confirms", async () => {
    const { steps, state, handlers } = screen();
    const revoke = vi.fn(async () => {
      steps.push("delete");
      // Until the server answers, the link still works and still shows as on.
      expect(state.token).not.toBeNull();
      return new Response(JSON.stringify({ ok: true }));
    });
    expect(await turnOffShareLink(revoke, handlers)).toBe(true);
    expect(steps).toEqual(["delete", "forget"]);
    expect(state).toEqual({ status: "off", token: null, error: null });
  });

  it("keeps the link on, with an error, when the server says no or can't be reached", async () => {
    for (const revoke of [async () => new Response("{}", { status: 500 }), async () => null, async () => Promise.reject(new TypeError("offline"))]) {
      const { steps, state, handlers } = screen();
      expect(await turnOffShareLink(revoke, handlers)).toBe(false);
      expect(steps).toEqual(["keep"]);
      expect(state).toEqual({ status: "live", token: "tok_live_crowd_link_123456", error: LINK_STILL_ON });
    }
  });

  it("treats a missing session as off: its link is gone with it", async () => {
    const { state, handlers } = screen();
    expect(await turnOffShareLink(async () => new Response("{}", { status: 404 }), handlers)).toBe(true);
    expect(state.token).toBeNull();
  });
});

describe("supersededLink", () => {
  it("names the old session's link once the screen is on a new session", () => {
    expect(supersededLink("session-a", "session-b")).toBe("session-a");
    expect(supersededLink("session-a", "session-a")).toBeNull();
    expect(supersededLink(null, "session-b")).toBeNull();
  });
});
