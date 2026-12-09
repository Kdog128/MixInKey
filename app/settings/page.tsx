import { PageHeader } from "@/components/page-header";
import { BackupRestore } from "@/components/settings/backup-restore";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Settings: today, backup and restore of everything the visitor has made (`components/settings/backup-restore.tsx`). */
export default function SettingsPage() {
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-4xl gap-6")}>
        <PageHeader icon="settings" title="Settings" description="Your MixInKey data lives with this browser. Back it up, or bring it to another device." />
        <BackupRestore />
      </div>
    </main>
  );
}
