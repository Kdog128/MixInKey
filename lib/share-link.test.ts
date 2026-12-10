import { describe, expect, it, vi } from "vitest";
import { LINK_STILL_ON, afterTurnOff, linkQueue, linksToTurnOff, replaceLink, screensShown, shownError, supersededLink, turnOffShareLink, type TrackedLinks } from "@/lib/share-link";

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

describe("linkQueue", () => {
  it("a new link asked for while the old one is being turned off ends up on screen and on", async () => {
    const queue = linkQueue();
    // The server: which tokens work. The screen: which token it shows.
    const server = new Set(["old-token"]);
    let screen: string | null = "old-token";
    let answerDelete!: () => void;
    const deleteAnswered = new Promise<void>((resolve) => (answerDelete = resolve));

    // Close: the server revokes at once, but its answer arrives late.
    const close = queue(() =>
      turnOffShareLink(
        async () => {
          server.clear();
          await deleteAnswered;
          return new Response("{}");
        },
        { onRevoked: () => (screen = null), onFailed: () => undefined }
      )
    );
    // New link, pressed right after.
    const rotate = queue(async () => {
      server.clear();
      server.add("new-token");
      screen = "new-token";
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    answerDelete();
    await Promise.all([close, rotate]);

    expect(screen).toBe("new-token");
    expect([...server]).toEqual(["new-token"]);
  });

  it("Close tapped while a new link is still being made ends with the link off, on the server and on screen", async () => {
    const queue = linkQueue();
    const server = new Set(["old-token"]);
    let screen: string | null = "old-token";
    let answerPost!: () => void;
    const postAnswered = new Promise<void>((resolve) => (answerPost = resolve));

    // New link: the server's answer is slow.
    const open = queue(async () => {
      await postAnswered;
      server.clear();
      server.add("new-token");
      screen = "new-token";
    });
    // Close, tapped before that answer.
    const close = queue(() =>
      turnOffShareLink(
        async () => {
          server.clear();
          return new Response("{}");
        },
        { onRevoked: () => (screen = null), onFailed: () => undefined }
      )
    );
    answerPost();
    await Promise.all([open, close]);
    expect(server.size).toBe(0);
    expect(screen).toBeNull();
  });

  it("keeps going after a change that throws", async () => {
    const queue = linkQueue();
    await expect(queue(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await queue(async () => "next")).toBe("next");
  });
});

describe("tracking links whose turn-off failed", () => {
  type Link = TrackedLinks & { status: string };
  const OFF: Link = { status: "off", session: null, token: null, error: null, failedOff: [] };

  it("keeps a failed turn-off on screen after the next publish succeeds", () => {
    let link: Link = { ...OFF, status: "live", session: "A", token: "tok-a" };
    link = afterTurnOff(link, "A", false, OFF); // Stop sharing failed
    link = { ...link, error: null }; // the heartbeat publish went through
    expect(shownError(link)).toBe(LINK_STILL_ON);
    expect(shownError({ error: "Couldn't update the crowd link; retrying.", failedOff: [] })).toBe("Couldn't update the crowd link; retrying.");
  });

  it("a set restarted on a new session keeps retrying the old link until it's confirmed off", () => {
    let link: Link = { ...OFF, status: "live", session: "A", token: "tok-a" };
    // Restart: turning A's link off fails, then the DJ makes a new link for B.
    link = afterTurnOff(link, "A", false, OFF);
    link = replaceLink(link, { ...OFF, status: "live", session: "B", token: "tok-b" });
    expect(shownError(link)).toBe(LINK_STILL_ON);
    expect(linksToTurnOff(link, "B")).toEqual(["A", "B"]);

    // Stop sharing: A goes this time, B fails.
    link = afterTurnOff(link, "A", true, OFF);
    expect(link).toMatchObject({ session: "B", token: "tok-b", failedOff: [] });
    link = afterTurnOff(link, "B", false, OFF);
    expect(linksToTurnOff(link, "B")).toEqual(["B"]);
    link = afterTurnOff(link, "B", true, OFF);
    expect(link).toEqual(OFF);
    expect(shownError(link)).toBeNull();
  });
});

describe("linksToTurnOff", () => {
  type Link = TrackedLinks & { status: string };
  const OFF: Link = { status: "off", session: null, token: null, error: null, failedOff: [] };

  it("Stop sharing in a restarted set also turns off the new session's link, which a queued New link makes after the list is taken", () => {
    // A's link is live; the set restarts as B and the DJ taps New link, then Stop sharing, before either has run.
    let link: Link = { ...OFF, status: "live", session: "A", token: "tok-a" };
    const stop = linksToTurnOff(link, "B");
    expect(stop).toEqual(["A", "B"]);
    // The queue runs: A off (the restart), New link makes B's, then Stop sharing's turn-offs.
    link = afterTurnOff(link, "A", true, OFF);
    link = replaceLink(link, { ...OFF, status: "live", session: "B", token: "tok-b" });
    for (const session of stop) link = afterTurnOff(link, session, true, OFF);
    expect(link).toEqual(OFF);
  });

  it("turns off just the current session's link when nothing else is tracked", () => {
    const live: Link = { ...OFF, status: "live", session: "A", token: "tok-a" };
    expect(linksToTurnOff(OFF, "A")).toEqual(["A"]);
    expect(linksToTurnOff(live, "A")).toEqual(["A"]);
  });
});

describe("screensShown", () => {
  it("shows the larger count while a link is live, and none once sharing stopped", () => {
    expect(screensShown({ token: "tok", screens: 1 }, 3)).toBe(3);
    expect(screensShown({ token: "tok", screens: 2 }, 0)).toBe(2);
    // Realtime's last count from the closed channel doesn't count once the link is off.
    expect(screensShown({ token: null, screens: 0 }, 3)).toBe(0);
  });
});
