import { afterEach, describe, expect, it, vi } from "vitest";
import { advancer } from "@/lib/dig/advance";

afterEach(() => vi.useRealTimers());

describe("advancer", () => {
  it("runs one advance after the delay, ignoring picks while it's pending (a double-click moves on once)", () => {
    vi.useFakeTimers();
    const advance = advancer(160);
    const moved = vi.fn();
    expect(advance.schedule(moved)).toBe(true);
    expect(advance.schedule(moved)).toBe(false);
    expect(advance.pending).toBe(true);
    vi.advanceTimersByTime(160);
    expect(moved).toHaveBeenCalledTimes(1);
    expect(advance.pending).toBe(false);
    expect(advance.schedule(moved)).toBe(true);
  });

  it("cancel drops a pending advance (Back, Clear, leaving the flow), so a cancelled retake doesn't save", () => {
    vi.useFakeTimers();
    const advance = advancer(160);
    const save = vi.fn();
    advance.schedule(save);
    advance.cancel();
    vi.advanceTimersByTime(1_000);
    expect(save).not.toHaveBeenCalled();
    expect(advance.pending).toBe(false);
  });
});
