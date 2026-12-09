import { PerformLauncher } from "@/components/perform-launcher/perform-launcher";
import { parsePerformPick } from "@/lib/perform-pick";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PerformPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const name = Array.isArray(params.name) ? params.name[0] : params.name;
  return <PerformLauncher initialPick={parsePerformPick(params)} workingSetName={name?.trim().slice(0, 200) || null} />;
}
