import type { Metadata } from "next";
import { ReviewOverview } from "@/components/review/review-overview";

export const metadata: Metadata = { title: "Review | MixInKey" };

export default function ReviewPage() {
  return <ReviewOverview />;
}
