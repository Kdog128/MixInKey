import { afterEach, describe, expect, it, vi } from "vitest";
import { readStoredSetlistRaw, SETLIST_STORAGE_KEY } from "@/lib/setlist";

afterEach(() => vi.unstubAllGlobals());

describe("readStoredSetlistRaw", () => {
  it("returns the stored working set as is", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === SETLIST_STORAGE_KEY ? '[{"spotify_id":"a"}]' : null) });
    expect(readStoredSetlistRaw()).toBe('[{"spotify_id":"a"}]');
  });

  it("returns null instead of throwing when the browser blocks storage (so /perform still renders)", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    expect(readStoredSetlistRaw()).toBeNull();
  });
});
