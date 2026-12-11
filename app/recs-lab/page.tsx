import type { Metadata } from "next";
import { RecsLab } from "@/components/recs-lab";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Unlisted: the owner's golden-set ratings for the recommendation engine (`components/recs-lab.tsx`). */
export const metadata: Metadata = { title: "Recs lab", robots: { index: false, follow: false } };

export default function RecsLabPage() {
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-5xl gap-4")}>
        <RecsLab />
      </div>
    </main>
  );
}
