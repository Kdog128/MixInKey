import { describe, expect, it } from "vitest";
import { isShortcut, tabFocusTracker } from "@/lib/perform/shortcuts";

/** An element that answers `closest` for the selectors it would match. */
const el = (...matches: string[]) =>
  ({ closest: (selector: string) => (selector.split(",").some((s) => matches.includes(s.trim())) ? {} : null) }) as unknown as Element;

const press = (key: string, target: Element | null, mods: Partial<Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey">> = {}) => ({
  key,
  target,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...mods,
});

describe("isShortcut", () => {
  const button = el("button");

  it("leaves Space to a button reached with Tab, so it presses the button", () => {
    expect(isShortcut(press(" ", button), button)).toBe(false);
    expect(isShortcut(press(" ", el("[role='button']")), null)).toBe(true);
  });

  it("keeps Space as the shortcut on a clicked button, and other keys on a tabbed one", () => {
    expect(isShortcut(press(" ", button), null)).toBe(true);
    expect(isShortcut(press(" ", button), el("button"))).toBe(true);
    expect(isShortcut(press("ArrowRight", button), button)).toBe(true);
    expect(isShortcut(press("s", button), button)).toBe(true);
  });

  it("never takes keys typed into a field or pressed with a modifier", () => {
    expect(isShortcut(press(" ", el("input")), null)).toBe(false);
    expect(isShortcut(press("s", el("[contenteditable='true']")), null)).toBe(false);
    expect(isShortcut(press("f", el("div"), { metaKey: true }), null)).toBe(false);
    expect(isShortcut(press(" ", el("div")), null)).toBe(true);
    expect(isShortcut(press(" ", null), null)).toBe(true);
  });
});

describe("tabFocusTracker", () => {
  it("remembers what Tab focused, through a focus trap's guard, until focus moves another way", () => {
    const t = tabFocusTracker();
    const [guard, back, endSet] = [el("span"), el("button"), el("button")];
    t.keydown("Shift");
    t.keydown("Tab");
    t.focusin(guard);
    t.focusin(back);
    t.keyup("Tab");
    expect(t.tabbed).toBe(back);

    // A shortcut key leaves the tabbed button focused (and tabbed).
    t.keydown("s");
    expect(t.tabbed).toBe(back);

    // Clicking End set focuses it by pointer.
    t.pointerdown();
    t.focusin(endSet);
    expect(t.tabbed).toBe(null);

    // Focus handed back by script (a panel closing with Escape) isn't a Tab either.
    t.keydown("Tab");
    t.focusin(back);
    t.keyup("Tab");
    t.keydown("Escape");
    t.focusin(endSet);
    expect(t.tabbed).toBe(null);
  });
});
