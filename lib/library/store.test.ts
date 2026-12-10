import { afterEach, describe, expect, it } from "vitest";
import { forgetLibrary, lastLibrary, saveLibrary, type StoredLibrary } from "@/lib/library/store";

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe("library store with storage blocked", () => {
  it("has no last library, and saving or forgetting one doesn't fail, so the page isn't stuck loading and a scan still works", async () => {
    // A browser that blocks storage throws as soon as the property is read.
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    const library = { folder: "Music", files: [], scannedAt: "2026-12-10T21:00:00.000Z", handle: null } as unknown as StoredLibrary;
    await expect(lastLibrary()).resolves.toBeNull();
    await expect(saveLibrary(library)).resolves.toBeUndefined();
    await expect(forgetLibrary("Music")).resolves.toBeUndefined();
  });
});
