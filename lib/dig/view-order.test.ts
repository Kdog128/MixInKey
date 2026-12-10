import { describe, expect, it } from "vitest";
import { viewOrder } from "@/lib/dig/view-order";

describe("viewOrder", () => {
  it("applies a poll's answer when nothing happened meanwhile", () => {
    const order = viewOrder();
    expect(order.poll()()).toBe(true);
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
    expect(mutation()).toBe(true);
    expect(poll()).toBe(false);
    expect(order.poll()()).toBe(true);
  });

  it("applies only the newest mutation's answer when two overlap, whichever lands first", () => {
    const order = viewOrder();
    const first = order.mutation();
    const second = order.mutation();
    expect(second()).toBe(true);
    expect(first()).toBe(false);

    const third = order.mutation();
    const fourth = order.mutation();
    expect(third()).toBe(false);
    expect(fourth()).toBe(true);
  });
});
