import { GigTabRedirect } from "@/components/gigs/gig-tab-redirect";
import { PerformLauncher } from "@/components/perform-launcher/perform-launcher";
import { parsePerformMode, parsePerformPick } from "@/lib/perform-pick";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The launcher for a picked set (`lib/perform-pick.ts`); with nothing picked, the current gig's Perform tab. */
export default async function PerformPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const name = Array.isArray(params.name) ? params.name[0] : params.name;
  const pick = parsePerformPick(params);
  if (!pick) return <GigTabRedirect stage="perform" />;
  return (
    <PerformLauncher
      initialPick={pick}
      startMode={parsePerformMode(params)}
      workingSetName={name?.trim().slice(0, 200) || null}
    />
  );
}
