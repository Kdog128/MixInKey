"use client";

/**
 * "Skip to content": the first Tab stop on every page, so keyboard users don't
 * Tab through the whole sidebar first (WCAG 2.4.1). Hidden until focused; moves
 * focus to the page's `<main>` (each page renders its own).
 */
export function SkipLink() {
  return (
    <a
      href="#main"
      onClick={(event) => {
        const main = document.querySelector("main");
        if (!main) return;
        event.preventDefault();
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        main.focus();
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[300] focus:rounded-lg focus:border focus:border-border-control focus:bg-popover focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg"
    >
      Skip to content
    </a>
  );
}
