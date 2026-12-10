import { describe, expect, it } from "vitest";
import { FrameGovernor, frameStats, QUALITY_LEVELS, renderSize } from "@/lib/visualizer/perf";

const feed = (governor: FrameGovernor, ms: number, totalMs: number) => {
  let changes = 0;
  for (let t = 0; t < totalMs; t += ms) if (governor.push(ms)) changes++;
  return changes;
};

describe("frame governor", () => {
  it("stays at full quality at 60 fps", () => {
    const governor = new FrameGovernor();
    expect(feed(governor, 1000 / 60, 10_000)).toBe(0);
    expect(governor.level).toBe(0);
    expect(governor.stats().fps).toBeCloseTo(60, 0);
  });

  it("steps down after about a second of slipping frames, one level at a time, to the floor", () => {
    const governor = new FrameGovernor();
    feed(governor, 30, 1500);
    expect(governor.level).toBe(1);
    expect(governor.quality).toEqual(QUALITY_LEVELS[1]);
    feed(governor, 30, 20_000);
    expect(governor.level).toBe(QUALITY_LEVELS.length - 1);
  });

  it("tries a level up after 4 s keeping up with the display, and waits twice as long after a relapse", () => {
    const governor = new FrameGovernor();
    feed(governor, 30, 1500);
    expect(governor.level).toBe(1);
    feed(governor, 1000 / 60, 5000);
    expect(governor.level).toBe(0);
    // Too much again straight away: down, and the next try waits 8 s.
    feed(governor, 30, 1500);
    expect(governor.level).toBe(1);
    feed(governor, 1000 / 60, 6000);
    expect(governor.level).toBe(1);
    feed(governor, 1000 / 60, 3000);
    expect(governor.level).toBe(0);
  });

  it("steps down when every frame is slow, even a few a second", () => {
    const governor = new FrameGovernor();
    for (let i = 0; i < 10; i++) governor.push(300);
    expect(governor.level).toBeGreaterThan(0);
    expect(governor.stats().fps).toBeGreaterThan(0);
  });

  it("ignores hidden-tab gaps", () => {
    const governor = new FrameGovernor();
    for (let i = 0; i < 20; i++) governor.push(2000);
    expect(governor.level).toBe(0);
    expect(governor.stats().fps).toBe(0);
  });

  it("reports fps, mean and p95", () => {
    const stats = frameStats([10, 10, 10, 10, 10, 10, 10, 10, 10, 30]);
    expect(stats.meanMs).toBe(12);
    expect(stats.p95Ms).toBe(30);
    expect(stats.fps).toBeCloseTo(83.3, 1);
  });
});

describe("render size", () => {
  it("renders device pixels up to 1080p and scales with quality", () => {
    expect(renderSize(1920, 1080, 1, QUALITY_LEVELS[0])).toEqual({ width: 1920, height: 1080 });
    expect(renderSize(1440, 900, 2, QUALITY_LEVELS[0]).width).toBeLessThanOrEqual(1920 * 1.01);
    expect(renderSize(1920, 1080, 1, QUALITY_LEVELS[2])).toEqual({ width: 960, height: 540 });
    // A phone at 3× (1170 × 2532) is over the budget: fewer pixels, same shape.
    const phone = renderSize(390, 844, 3, QUALITY_LEVELS[0]);
    expect(phone.width * phone.height).toBeLessThanOrEqual(1920 * 1080 * 1.01);
    expect(phone.width / phone.height).toBeCloseTo(390 / 844, 2);
  });
});
