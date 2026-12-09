import type { Metadata } from "next";
import { GraveyardPage } from "@/components/graveyard/graveyard-page";

export const metadata: Metadata = { title: "Track graveyard | MixInKey" };

export default function Page() {
  return <GraveyardPage />;
}
