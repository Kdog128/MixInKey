import { GigReview } from "@/components/review/gig-review";

export default async function GigReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GigReview id={id} />;
}
