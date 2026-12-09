import { PageHeader } from "@/components/page-header";
import { AccountCard } from "@/components/settings/account-card";
import { BackupRestore } from "@/components/settings/backup-restore";
import { LastfmConnection } from "@/components/settings/lastfm-connection";
import { SpotifyConnection } from "@/components/settings/spotify-connection";
import { PAGE_CONTENT_CLASS } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/** Settings: the optional account (behind `ACCOUNTS`), listening connections (Spotify behind `SPOTIFY_OAUTH`, Last.fm) and backup and restore of everything the visitor has made. */
export default function SettingsPage() {
  return (
    <main className="min-h-screen font-sans">
      <div className={cn(PAGE_CONTENT_CLASS, "max-w-4xl gap-6")}>
        <PageHeader icon="settings" title="Settings" description="Your MixInKey data lives with this browser. Connect your listening, back it up, or bring it to another device." />
        <AccountCard />
        <SpotifyConnection />
        <LastfmConnection />
        <BackupRestore />
      </div>
    </main>
  );
}
