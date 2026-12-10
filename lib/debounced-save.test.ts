import { afterEach, describe, expect, it, vi } from "vitest";
import { debouncedSave } from "@/lib/debounced-save";

afterEach(() => vi.useRealTimers());

describe("debouncedSave", () => {
  it("sends only the last value once typing stops", async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const save = debouncedSave(async (value: string) => void sent.push(value), 600);
    save.schedule("/Mus");
    vi.advanceTimersByTime(300);
    save.schedule("/Music/DJ");
    vi.advanceTimersByTime(599);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    await save.settled();
    expect(sent).toEqual(["/Music/DJ"]);
  });

  it("flush sends a pending edit at once (the dialog closed before the delay), and only once", async () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const save = debouncedSave(async (value: string) => void sent.push(value), 600);
    save.schedule("/Music/DJ");
    await save.flush();
    expect(sent).toEqual(["/Music/DJ"]);
    vi.advanceTimersByTime(1000);
    await save.settled();
    expect(sent).toEqual(["/Music/DJ"]);
  });

  it("settled waits for a send in flight, so a fresh read sees the new copy", async () => {
    let finish = () => {};
    const server = { value: "old" };
    const save = debouncedSave((value: string) => new Promise<void>((resolve) => (finish = () => ((server.value = value), resolve()))), 600);
    save.schedule("new");
    void save.flush();
    let read: string | null = null;
    const reopened = save.settled().then(() => (read = server.value));
    await Promise.resolve();
    expect(read).toBeNull();
    finish();
    await reopened;
    expect(read).toBe("new");
  });

  it("keeps sends in order and survives a failed one", async () => {
    const sent: string[] = [];
    const save = debouncedSave(async (value: string) => {
      if (value === "bad") throw new Error("offline");
      sent.push(value);
    }, 10);
    save.schedule("bad");
    void save.flush();
    save.schedule("good");
    await save.flush();
    expect(sent).toEqual(["good"]);
  });
});
