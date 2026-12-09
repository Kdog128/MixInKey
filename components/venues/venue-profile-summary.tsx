import { Flame, Snowflake } from "lucide-react";
import type { VenueProfile } from "@/lib/venues/model";
import { EYEBROW_CLASS } from "@/lib/ui-surfaces";

const reviewed = (n: number) => (n === 0 ? "No reviewed gigs here yet" : `Learned from ${n} reviewed ${n === 1 ? "gig" : "gigs"}`);

/** A venue's profile at a glance: peak, tempo, genres, what landed, what got iced, the DJ's notes. */
export function VenueProfileSummary({ profile, learnedFrom }: { profile: VenueProfile; learnedFrom: number }) {
  const facts = [
    ["Peak", profile.peak_time ? `around ${profile.peak_time}` : null],
    ["Peak tempo", profile.peak_bpm ? `${profile.peak_bpm.min}–${profile.peak_bpm.max} BPM` : null],
    ["Works", profile.genres.length ? profile.genres.join(", ") : null],
  ].filter((fact): fact is [string, string] => fact[1] != null);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] text-muted-foreground">{reviewed(learnedFrom)}</p>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {(profile.works || profile.avoid) && (
        <div className="flex flex-col gap-1 text-sm">
          {profile.works && <p className="text-foreground/90">{profile.works}</p>}
          {profile.avoid && <p className="text-muted-foreground">Avoid: {profile.avoid}</p>}
        </div>
      )}
      {profile.best_tracks.length > 0 && <TrackList title="Landed here" icon="fire" tracks={profile.best_tracks} />}
      {profile.iced.length > 0 && <TrackList title="Iced here" icon="ice" tracks={profile.iced} />}
    </div>
  );
}

function TrackList({ title, icon, tracks }: { title: string; icon: "fire" | "ice"; tracks: VenueProfile["best_tracks"] }) {
  const Icon = icon === "fire" ? Flame : Snowflake;
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={EYEBROW_CLASS}>{title}</h3>
      <ul className="flex flex-col gap-1">
        {tracks.map((t) => (
          <li key={`${t.title}-${t.artist}`} className="flex min-w-0 items-center gap-2 text-sm">
            <Icon className={icon === "fire" ? "size-3.5 flex-shrink-0 text-orange-400" : "size-3.5 flex-shrink-0 text-sky-300"} />
            <span className="truncate text-foreground/90">
              {t.title} <span className="text-muted-foreground">· {t.artist}</span>
            </span>
            {t.bpm != null && <span className="ml-auto flex-shrink-0 font-mono text-xs text-muted-foreground">{t.bpm}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
