"use client";

import { useState } from "react";
import { AudioLines, ExternalLink, Loader2, LogIn } from "lucide-react";
import { toast } from "@/components/ui/toast";
import type { ExportTrack } from "@/lib/export/model";
import { exportToSpotify, spotifyConnectUrl, useSpotifyStatus } from "@/lib/spotify-client";
import { playlistPlan } from "@/lib/spotify-playlist";
import type { PlaylistExport } from "@/lib/spotify-user";
import { EYEBROW_CLASS, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const TARGET_CLASS =
  "flex w-full items-center gap-3 rounded-xl border border-border px-3.5 py-3 text-left transition-colors hover:border-[#1ed760]/40 hover:bg-[#1ed760]/10 disabled:cursor-not-allowed disabled:opacity-40";

/**
 * The export dialog's Spotify target: the set or pool as a new public
 * playlist on the DJ's Spotify (`POST /api/me/spotify/playlist`), the first
 * step of Spotify → Soundiiz → Beatport. Reports what couldn't go (no
 * Spotify id). Connect first when needed; hidden while `SPOTIFY_OAUTH` is off.
 */
export function SpotifyExport({ name, sourceLabel, tracks }: { name: string; sourceLabel: string; tracks: readonly ExportTrack[] }) {
  const status = useSpotifyStatus();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PlaylistExport | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!status?.enabled || status.missing.length > 0) return null;
  const items = tracks.map((t) => ({ spotify_id: t.spotify_id, title: t.title, artist: t.artist }));
  const ready = playlistPlan(items).uris.length;

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const made = await exportToSpotify({ name, description: `${sourceLabel} from MixInKey, ${new Date().toLocaleDateString()}`, tracks: items });
      setResult(made);
      toast({ title: "Playlist on Spotify", description: `${made.added} tracks in “${made.name}”.` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Spotify didn’t answer. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="spotify-export-title" className="mt-5" data-testid="spotify-export">
      <h3 id="spotify-export-title" className={cn(EYEBROW_CLASS, "mb-2")}>
        Send to Spotify
      </h3>
      <p className="mb-2 text-xs leading-relaxed text-muted-foreground">
        Step one of Spotify → Soundiiz → Beatport: make the playlist here, move it to Beatport with Soundiiz, and buy what you don’t own there.
      </p>
      {!status.connected ? (
        <a href={spotifyConnectUrl()} className={TARGET_CLASS} style={cohesiveSurfaceStyle()}>
          <LogIn className="size-5 flex-shrink-0 text-[#1ed760]" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">Connect Spotify</span>
            <span className="block text-xs text-muted-foreground">Then come back here to make the playlist</span>
          </span>
        </a>
      ) : (
        <button type="button" onClick={() => void send()} disabled={busy || ready === 0} className={TARGET_CLASS} style={cohesiveSurfaceStyle()}>
          {busy ? <Loader2 className="size-5 flex-shrink-0 animate-spin text-[#1ed760]" /> : <AudioLines className="size-5 flex-shrink-0 text-[#1ed760]" />}
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">Spotify playlist</span>
            <span className="block text-xs text-muted-foreground">
              {ready === 0 ? "No track here has a Spotify id" : `${ready} of ${tracks.length} tracks, as a public playlist on ${status.user?.name ?? "your account"}`}
            </span>
          </span>
        </button>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-400" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="mt-2 flex flex-col gap-1.5 rounded-lg border border-[#1ed760]/30 bg-[#1ed760]/5 px-3 py-2 text-sm" role="status" data-testid="spotify-export-result">
          <p className="text-foreground">
            “{result.name}” is on Spotify with {result.added} tracks.{" "}
            <a href={result.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-[#1ed760] hover:underline">
              Open in Spotify
              <ExternalLink className="size-3.5" />
            </a>
          </p>
          {result.missing.length > 0 && (
            <div className="text-xs text-amber-200">
              <p>{result.missing.length} without a Spotify id, so not on the playlist:</p>
              <ul className="mt-0.5 list-inside list-disc text-muted-foreground">
                {result.missing.map((t, i) => (
                  <li key={`${t.artist}-${t.title}-${i}`}>
                    {t.artist} — {t.title}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
