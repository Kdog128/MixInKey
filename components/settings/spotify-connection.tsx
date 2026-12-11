"use client";

import { useEffect, useState } from "react";
import { AudioLines, CheckCircle2, Loader2, LogIn, RefreshCw, Unlink } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { DigApiError, syncListening } from "@/lib/dig/client";
import { disconnectSpotify, fetchSpotifyStatus, spotifyConnectUrl, takeSpotifyReturn, useSpotifyStatus } from "@/lib/spotify-client";
import { ACCENT_BUTTON_CLASS, COHESIVE_INNER_CARD_CLASS, PAGE_SECTION_CARD_CLASS, SECONDARY_BUTTON_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const POWERS = [
  "Recently played fills the search box when you click into it",
  "Your top artists’ genres join your taste profile",
  "Your recent and top tracks seed suggestions",
  "Sets and pools go to a Spotify playlist (then Soundiiz → Beatport)",
];

/**
 * Settings → Spotify: connect (authorization code + PKCE, `lib/spotify-oauth.ts`),
 * who's connected, reconnect when a permission is missing, disconnect.
 * Renders nothing while the `SPOTIFY_OAUTH` flag is off (or still loading).
 */
export function SpotifyConnection() {
  const status = useSpotifyStatus();
  const [busy, setBusy] = useState<"disconnect" | "sync" | null>(null);
  // Nothing at all (not even a spinner) until the server says the flag is on: production stays as it was.
  if (!status?.enabled) return null;

  async function disconnect() {
    setBusy("disconnect");
    try {
      await disconnectSpotify();
      toast({ title: "Spotify disconnected", description: "MixInKey forgot the connection in this browser. Your taste profile keeps the top artists until you remove them on the Taste page." });
    } catch {
      toast({ title: "Couldn’t disconnect Spotify", description: "The server didn’t answer. Try again in a moment.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  async function sync() {
    setBusy("sync");
    toast((await syncTopArtists()).toast);
    setBusy(null);
  }

  const connect = (label: string) => (
    <a href={spotifyConnectUrl("/settings")} className={cn(ACCENT_BUTTON_CLASS, "h-10 self-start px-4")}>
      <LogIn className="size-4" />
      {label}
    </a>
  );

  return (
    <section aria-labelledby="spotify-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-4")} style={cohesiveCardStyle()} data-testid="spotify-connection">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="spotify-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
            <AudioLines className="size-4 text-[#1ed760]" />
            Spotify
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Bring your listening into MixInKey. Your Spotify login stays on the server, sealed in a cookie; this page never sees it.</p>
        </div>
        {status.mock && <span className="flex-shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground ring-1 ring-border">Mock</span>}
      </div>

      <ul className="grid gap-x-6 gap-y-1 text-sm text-foreground/85 sm:grid-cols-2">
        {POWERS.map((line) => (
          <li key={line} className="flex gap-2">
            <span className="text-[#1ed760]" aria-hidden="true">·</span>
            {line}
          </li>
        ))}
      </ul>

      <div className={cn(COHESIVE_INNER_CARD_CLASS, "flex flex-col gap-3 p-4")} style={cohesiveSurfaceStyle()}>
        {status.missing.length > 0 ? (
          <p className="text-sm text-amber-200">
            Spotify sign-in is switched on but not set up on this server yet. Missing: {status.missing.join(", ")}. See docs/SPOTIFY_SETUP.md.
          </p>
        ) : status.connected ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm text-foreground" data-testid="spotify-connected">
                <CheckCircle2 className="size-4 text-emerald-300" />
                Connected as <span className="font-semibold">{status.user?.name}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void sync()} disabled={busy != null} className={cn(SECONDARY_BUTTON_CLASS, "h-10 px-4")} style={cohesiveSurfaceStyle()}>
                  {busy === "sync" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  Update top artists
                </button>
                <button type="button" onClick={() => void disconnect()} disabled={busy != null} className={cn(SECONDARY_BUTTON_CLASS, "h-10 px-4")} style={cohesiveSurfaceStyle()}>
                  {busy === "disconnect" ? <Loader2 className="size-4 animate-spin" /> : <Unlink className="size-4" />}
                  Disconnect
                </button>
              </div>
            </div>
            {status.missing_scopes.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-amber-200">This connection is missing a permission MixInKey now uses ({status.missing_scopes.join(", ")}). Reconnect to allow it.</p>
                {connect("Reconnect Spotify")}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Disconnecting forgets the connection in this browser. To remove MixInKey’s access completely, also remove it under Manage apps on your Spotify account page.</p>
          </>
        ) : (
          <>
            {connect("Connect Spotify")}
            <p className="text-xs text-muted-foreground">While MixInKey’s Spotify app is on Spotify’s Personal tier, only its owner and up to 5 accounts they allow-list can connect.</p>
          </>
        )}
      </div>
    </section>
  );
}

/** Pulls the connected DJ's top artists into the taste profile (`/api/taste/listening`); never throws. */
async function syncTopArtists(): Promise<{ ok: boolean; toast: Parameters<typeof toast>[0] }> {
  try {
    const taste = await syncListening({ source: "spotify" });
    return { ok: true, toast: taste.toast ?? { title: "Top artists updated" } };
  } catch (err) {
    return { ok: false, toast: { title: "Couldn’t read your top artists", description: err instanceof DigApiError || err instanceof Error ? err.message : undefined, variant: "destructive" } };
  }
}

/**
 * App-wide: when a Spotify sign-in lands back on any page, explain how it
 * went, refresh the shared status, and on success pull the top artists into
 * the taste profile.
 */
export function SpotifyReturnToast() {
  useEffect(() => {
    const back = takeSpotifyReturn();
    if (!back) return;
    void fetchSpotifyStatus(true);
    if (back.outcome !== "connected") return void toast(back.toast);
    void syncTopArtists().then(({ ok, toast: synced }) =>
      toast(ok ? { ...back.toast, description: `${synced.title}, now in your taste profile. Recently played fills your search.` } : synced)
    );
  }, []);
  return null;
}
