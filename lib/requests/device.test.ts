import { describe, expect, it } from "vitest";
import { guestDevice } from "@/lib/requests/device";

const blocked = () => {
  throw new DOMException("The operation is insecure.", "SecurityError");
};

describe("a guest phone's device id", () => {
  it("is kept in localStorage", () => {
    const store = new Map<string, string>();
    const storage = () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    const first = guestDevice(storage)();
    expect(first).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(guestDevice(storage)()).toBe(first);
  });

  it("without storage, is random per page and steady within it, never one id shared by every blocked phone", () => {
    const sam = guestDevice(blocked);
    const ana = guestDevice(blocked);
    expect(sam()).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(sam()).toBe(sam());
    expect(ana()).not.toBe(sam());
    expect(sam()).not.toBe("no-storage");
  });

  it("stays steady when reads work but writes don't (storage full)", () => {
    const full = () => ({ getItem: () => null, setItem: () => blocked() });
    const id = guestDevice(full);
    expect(id()).toBe(id());
  });
});
