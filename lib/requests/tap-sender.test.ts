import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactionCounts } from "@/lib/requests/model";
import { tapSender, type TapAnswer } from "@/lib/requests/tap-sender";

afterEach(() => vi.useRealTimers());

/** A server that takes one batch a second per guest; each request reaches it after `upstream[i]` ms (the network varies) and answers at once. */
function server(upstream: number[] = []) {
  const received: { at: number; counts: ReactionCounts }[] = [];
  let lastAccepted = Number.NEGATIVE_INFINITY;
  let calls = 0;
  const send = (counts: ReactionCounts) =>
    new Promise<TapAnswer>((resolve) => {
      setTimeout(() => {
        const arrives = Date.now();
        if (arrives - lastAccepted < 1000) return resolve({ error: "That's a lot of tapping", retryAfterMs: 1000 - (arrives - lastAccepted) });
        lastAccepted = arrives;
        received.push({ at: arrives, counts });
        resolve({ reactions: counts });
      }, upstream[calls++] ?? 20);
    });
  return { send, received };
}

describe("tapSender", () => {
  it("batches a burst into one send", async () => {
    vi.useFakeTimers();
    const { send, received } = server();
    const sender = tapSender(send, () => {});
    for (let i = 0; i < 3; i++) sender.tap("fire");
    sender.tap("hands");
    await vi.advanceTimersByTimeAsync(2000);
    expect(received.map((r) => r.counts)).toEqual([{ fire: 3, ice: 0, hands: 1 }]);
  });

  it("keeps a second a guest between sends and loses no taps, even when one request is slow to arrive", async () => {
    vi.useFakeTimers();
    // The first batch takes a second to reach the server, the next ones arrive at once.
    const { send, received } = server([1000]);
    const answers: TapAnswer[] = [];
    const sender = tapSender(send, (a) => answers.push(a));
    // Taps through five seconds: one every 500 ms (under the per-batch cap of 5).
    for (let i = 0; i < 10; i++) {
      sender.tap("fire");
      await vi.advanceTimersByTimeAsync(500);
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect(received.length).toBeGreaterThan(1);
    for (let i = 1; i < received.length; i++) expect(received[i].at - received[i - 1].at).toBeGreaterThanOrEqual(1000);
    expect(received.reduce((n, r) => n + r.counts.fire, 0)).toBe(10);
    expect(answers.every((a) => "reactions" in a)).toBe(true);
  });

  it("puts a batch turned away as too fast back for the next send", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const sent: ReactionCounts[] = [];
    const sender = tapSender(async (counts) => {
      calls++;
      if (calls === 1) return { error: "That's a lot of tapping", retryAfterMs: 700 };
      sent.push(counts);
      return { reactions: counts };
    }, () => {});
    sender.tap("ice");
    sender.tap("ice");
    await vi.advanceTimersByTimeAsync(1300);
    sender.tap("ice");
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toEqual([{ fire: 0, ice: 3, hands: 0 }]);
  });

  it("waits out the server's Retry-After even when a tap has already set a timer", async () => {
    vi.useFakeTimers();
    const sendTimes: number[] = [];
    let first = true;
    const sender = tapSender(async () => {
      sendTimes.push(Date.now());
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (first) {
        first = false;
        return { error: "That's a lot of tapping", retryAfterMs: 3000 };
      }
      return { reactions: { fire: 0, ice: 0, hands: 0 } };
    }, () => {});
    sender.tap("fire");
    await vi.advanceTimersByTimeAsync(1250);
    // A tap while the first batch is on its way sets the usual batch timer, sooner than the server's wait.
    sender.tap("fire");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sendTimes).toHaveLength(2);
    expect(sendTimes[1] - (sendTimes[0] + 100)).toBeGreaterThanOrEqual(3000);
  });

  it("sends nothing more after stop", async () => {
    vi.useFakeTimers();
    const { send, received } = server();
    const sender = tapSender(send, () => {});
    sender.tap("fire");
    sender.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(received).toEqual([]);
  });
});
