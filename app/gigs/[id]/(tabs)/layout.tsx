import { GigDetail } from "@/components/gigs/gig-detail";

/** A gig's page: one tab per built cycle stage, sharing the gig's header and stage (`lib/cycle.ts`). */
export default async function GigLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GigDetail id={id}>{children}</GigDetail>;
}
