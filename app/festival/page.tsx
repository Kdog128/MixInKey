import type { Metadata } from "next";
import { FestivalMatch } from "@/components/festival/festival-match";
import { PageHeader } from "@/components/page-header";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Festival Match | MixInKey" };

/** Festival Match (Tools): a lineup scored against the DJ's taste, sets and lists (`components/festival/`). */
export default function FestivalPage() {
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-6xl gap-4")}>
        <PageHeader
          icon="tent"
          title="Festival Match"
          description="Paste a lineup or a festival page, and see who’s worth crossing the field for: every act scored against your taste, your sets and your lists."
        />
        <FestivalMatch />
      </div>
    </main>
  );
}
