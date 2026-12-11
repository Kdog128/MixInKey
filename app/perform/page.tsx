import type { Metadata } from "next";
import { PerformLauncher } from "@/components/perform-launcher/perform-launcher";
import { parsePerformMode, parsePerformPick } from "@/lib/perform-pick";

export const metadata: Metadata = { title: "Perform" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PerformPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const name = Array.isArray(params.name) ? params.name[0] : params.name;
  const pick = parsePerformPick(params);
  return (
    <PerformLauncher
      initialPick={pick}
      startMode={pick ? parsePerformMode(params) : null}
      workingSetName={name?.trim().slice(0, 200) || null}
    />
  );
}
