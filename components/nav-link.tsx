import Link from "next/link";
import type { ComponentProps } from "react";
import type { NavItem } from "@/lib/nav-items";

/**
 * A nav item's link: client-side, or a plain document load for items marked
 * `fullPageLoad` (the Studio's cross-origin isolation headers only come with
 * a document request). Used by the sidebar, the phone nav and the 404 page.
 */
export function NavLink({ item, ...props }: { item: NavItem } & Omit<ComponentProps<"a">, "href">) {
  return item.fullPageLoad ? <a href={item.href} {...props} /> : <Link href={item.href} {...props} />;
}
