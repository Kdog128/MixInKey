import { GigDetail } from "@/components/gigs/gig-detail";

export default async function GigPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GigDetail id={id} />;
}
