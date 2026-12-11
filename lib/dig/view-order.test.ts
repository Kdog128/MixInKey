import { describe, expect, it } from "vitest";
import { viewOrder } from "@/lib/dig/view-order";

describe("viewOrder", () => {
  it("applies a poll's answer when nothing happened meanwhile, and a lone mutation's without a reconcile", () => {
    const order = viewOrder();
    expect(order.poll()()).toBe(true);
    expect(order.mutation()()).toEqual({ apply: true, reconcile: false });
  });

  it("drops a poll that was in flight when a mutation started", () => {
    const order = viewOrder();
    const poll = order.poll();
    order.mutation();
    expect(poll()).toBe(false);
  });

  it("drops a poll that left while a mutation was in flight, once the mutation's answer is applied", () => {
    const order = viewOrder();
    const mutation = order.mutation();
    const poll = order.poll();
    expect(mutation().apply).toBe(true);
    expect(poll()).toBe(false);
    expect(order.poll()()).toBe(true);
  });

  it("applies only the newest mutation's answer when two overlap, and reads the server once both have settled", () => {
    const order = viewOrder();
    const first = order.mutation();
    const second = order.mutation();
    // The newer one lands first: shown at once, but the older one may have been saved after it.
    expect(second()).toEqual({ apply: true, reconcile: false });
    expect(first()).toEqual({ apply: false, reconcile: true });

    const third = order.mutation();
    const fourth = order.mutation();
    expect(third()).toEqual({ apply: false, reconcile: false });
    expect(fourth()).toEqual({ apply: true, reconcile: true });
    // Settling twice (an answer, then a throw) counts once.
    expect(fourth()).toEqual({ apply: false, reconcile: false });
  });

  it("drops polls still in flight when the reconcile read is asked for, so an older view can't land after it", () => {
    const order = viewOrder();
    const older = order.mutation();
    const newer = order.mutation();
    expect(newer().apply).toBe(true);
    const poll = order.poll();
    expect(older().reconcile).toBe(true);
    expect(poll()).toBe(false);
    expect(order.poll()()).toBe(true);
  });
});
