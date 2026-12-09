import { VenueDetail } from "@/components/venues/venue-detail";

export default async function VenuePage({ params }: { params: Promise<{ id: string }> }) {
  return <VenueDetail id={(await params).id} />;
}
