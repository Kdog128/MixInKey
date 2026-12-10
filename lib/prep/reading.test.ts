import { describe, expect, it, vi } from "vitest";
import type { PrepTrack } from "@/lib/prep/model";
import { NOWHERE_TO_SAVE, saveConfirmedReading } from "@/lib/prep/reading";

const track = (spotify_id: string | null, poolRowId: string | null) => ({ spotify_id, poolRowId, artist: "Artist", title: "Title" }) as PrepTrack;
const reading = { bpm: 128, musical_key: "A minor" };
const writers = () => ({ cache: vi.fn(async () => {}), poolRow: vi.fn(async () => {}) });

describe("saveConfirmedReading", () => {
  it("refuses an unmatched Rekordbox track outside the pool instead of reporting a save that won't stick", async () => {
    const w = writers();
    await expect(saveConfirmedReading(track("rekordbox:17", null), reading, w)).rejects.toThrow(NOWHERE_TO_SAVE);
    await expect(saveConfirmedReading(track(null, null), reading, w)).rejects.toThrow(NOWHERE_TO_SAVE);
    expect(w.cache).not.toHaveBeenCalled();
    expect(w.poolRow).not.toHaveBeenCalled();
  });

  it("saves a Spotify track to the cache, and to its pool row when it has one", async () => {
    const w = writers();
    await saveConfirmedReading(track("4uLU6hMCjMI75M1A2tKUQC", null), reading, w);
    expect(w.cache).toHaveBeenCalledTimes(1);
    expect(w.poolRow).not.toHaveBeenCalled();
    await saveConfirmedReading(track("4uLU6hMCjMI75M1A2tKUQC", "row-1"), reading, w);
    expect(w.cache).toHaveBeenCalledTimes(2);
    expect(w.poolRow).toHaveBeenCalledWith("row-1", reading);
  });

  it("saves an unmatched Rekordbox track that's in the pool to its pool row only", async () => {
    const w = writers();
    await saveConfirmedReading(track("rekordbox:17", "row-2"), reading, w);
    expect(w.cache).not.toHaveBeenCalled();
    expect(w.poolRow).toHaveBeenCalledWith("row-2", reading);
  });
});
