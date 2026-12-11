import type { Metadata } from "next";
import { CompatibilityPage } from "@/components/compatibility-page";
import { pageTitle } from "@/lib/page-title";

// The root layout's title template skips pages in its own segment, so this one adds the suffix itself.
export const metadata: Metadata = { title: { absolute: pageTitle("Compatibility") } };

export default function Home() {
  return <CompatibilityPage />;
}
