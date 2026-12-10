import type { Metadata } from "next";
import { TITLE_TEMPLATE } from "@/lib/page-title";

export const metadata: Metadata = { title: { default: "Gigs", template: TITLE_TEMPLATE } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
