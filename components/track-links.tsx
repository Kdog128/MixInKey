/**
 * Link-out icons to a track's SoundCloud and Hypeddit pages (link out only;
 * MixInKey never downloads from them). Small tinted pills in the app's
 * third-party badge style (`source-badges-footer.tsx`), as tall as the
 * wildcard badge so they sit on a title line without growing it; 4 px apart,
 * so two 20 px targets still meet WCAG 2.2's 24 px spacing. The glyphs are
 * MixInKey's own drawings, not the services' logos. Renders nothing when a
 * track has neither page.
 *
 * Used on pool and bench rows (`components/dig/dig-track-row.tsx`), Set
 * Planner rows of a gig's set, the review's transitions and the shared pool
 * page. Key exports: `TrackLinkOuts`.
 */
import { LINK_OUT_LABELS, LINK_OUT_SERVICES, type LinkOutService, type TrackLinks } from "@/lib/track-links";
import { cn } from "@/lib/utils";

const STYLE: Record<LinkOutService, string> = {
  soundcloud: "border-[#ff5500]/45 bg-[#ff5500]/12 text-[#ff8a4c] hover:bg-[#ff5500]/25",
  hypeddit: "border-teal-400/40 bg-teal-400/10 text-teal-300 hover:bg-teal-400/20",
};

const VERB: Record<LinkOutService, string> = { soundcloud: "Listen on", hypeddit: "Open on" };

function Glyph({ service }: { service: LinkOutService }) {
  return service === "soundcloud" ? (
    <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
      <path d="M1.25 9.75v2.5M3 8.75v3.5M4.75 7.75v4.5M6.5 6.75v5.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M8.25 12.5V5.4a3.9 3.9 0 0 1 5.3 3.1 2 2 0 0 1-.3 4Z" fill="currentColor" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
      <path d="M4.25 2.75v10.5M11.75 2.75v10.5M4.25 8h7.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** One pill per page the track has, in a fixed order (SoundCloud, then Hypeddit). */
export function TrackLinkOuts({ links, title, className }: { links: TrackLinks; title: string; className?: string }) {
  const services = LINK_OUT_SERVICES.filter((service) => links[service]);
  if (services.length === 0) return null;
  return (
    <span className={cn("inline-flex flex-shrink-0 items-center gap-1", className)}>
      {services.map((service) => (
        <a
          key={service}
          href={links[service]}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${VERB[service]} ${LINK_OUT_LABELS[service]}: ${title}`}
          title={`${VERB[service]} ${LINK_OUT_LABELS[service]}`}
          data-link-out={service}
          className={cn(
            "inline-flex size-5 items-center justify-center rounded-full border transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50",
            STYLE[service]
          )}
        >
          <Glyph service={service} />
        </a>
      ))}
    </span>
  );
}
