import type { Metadata } from "next";
import { PrepOverview } from "@/components/prep/prep-overview";

export const metadata: Metadata = { title: "Prep | MixInKey" };

export default function PrepPage() {
  return <PrepOverview />;
}
