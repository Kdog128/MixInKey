import type { Metadata } from "next";
import { TasteProfile } from "@/components/dig/taste-profile";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Taste profile" };

/** The taste profile: Krate's 10-question quiz, then what MixInKey learned (`components/dig/taste-profile.tsx`). */
export default function TastePage() {
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-5xl gap-4")}>
        <TasteProfile />
      </div>
    </main>
  );
}
