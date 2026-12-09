/**
 * A DJ's recorded mix on SoundCloud or Mixcloud (`gigs.mix_url`, Phase 6),
 * pure: validating the link and turning it into the provider's official
 * embed player for the shared tracklist page (`/t/<token>`).
 *
 * `mixEmbed` accepts only `https` links, without credentials or a port, to
 * - a SoundCloud track (`/artist/track`) or playlist (`/artist/sets/name`) on
 *   `soundcloud.com`, `www.soundcloud.com` or `m.soundcloud.com` — not the
 *   `on.soundcloud.com` short links, which the widget can't play (paste the
 *   full link) — → `https://w.soundcloud.com/player/?url=…` (166 px);
 * - a Mixcloud show (`/user/show/`) on `mixcloud.com`, `www.` or `m.` →
 *   `https://player-widget.mixcloud.com/widget/iframe/?feed=…` (120 px).
 * The link is stored canonical (query and fragment dropped). Anything else
 * is null; `mixUrlSchema` turns that into a validation error for the gig
 * routes (empty clears the link).
 *
 * Used by `lib/gigs/model.ts` (`PATCH /api/gigs/[id]`), `lib/review/share.ts`
 * and the review page's share card. Key exports: `mixEmbed`, `mixUrlSchema`,
 * `MixEmbed`, `MIX_URL_HINT`.
 */
import { z } from "zod";

export interface MixEmbed {
  provider: "soundcloud" | "mixcloud";
  /** The link as the DJ's listeners should open it (canonical host). */
  url: string;
  /** The provider's official embed player. */
  embed_url: string;
  /** The player's height in px. */
  height: number;
}

const HOSTS: Record<string, MixEmbed["provider"]> = {
  "soundcloud.com": "soundcloud",
  "www.soundcloud.com": "soundcloud",
  "m.soundcloud.com": "soundcloud",
  "mixcloud.com": "mixcloud",
  "www.mixcloud.com": "mixcloud",
  "m.mixcloud.com": "mixcloud",
};

const SEGMENT = /^[A-Za-z0-9_.~%-]+$/;

/** The official embed for a SoundCloud or Mixcloud link, or null for anything else. */
export function mixEmbed(input: string | null | undefined): MixEmbed | null {
  let url: URL;
  try {
    url = new URL((input ?? "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const provider = Object.hasOwn(HOSTS, url.hostname) ? HOSTS[url.hostname] : undefined;
  if (!provider) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length < 2 || segments.length > 3 || !segments.every((s) => SEGMENT.test(s))) return null;
  const path = `/${segments.join("/")}`;

  if (provider === "soundcloud") {
    // A track (/artist/track) or a playlist (/artist/sets/name).
    if (segments.length === 3 && segments[1] !== "sets") return null;
    const canonical = `https://soundcloud.com${path}`;
    const params = new URLSearchParams({ url: canonical, color: "#a855f7", auto_play: "false", hide_related: "true", show_comments: "false", show_user: "true", show_reposts: "false", visual: "false" });
    return { provider, url: canonical, embed_url: `https://w.soundcloud.com/player/?${params}`, height: 166 };
  }
  // A Mixcloud show: /user/show/.
  if (segments.length !== 2) return null;
  const feed = `${path}/`;
  const canonical = `https://www.mixcloud.com${feed}`;
  const params = new URLSearchParams({ hide_cover: "1", feed });
  return { provider, url: canonical, embed_url: `https://player-widget.mixcloud.com/widget/iframe/?${params}`, height: 120 };
}

export const MIX_URL_HINT = "Use a full https link to a SoundCloud track or set, or a Mixcloud show.";

/** A mix link field: empty or null clears it, otherwise it must be a SoundCloud or Mixcloud link (stored canonical). */
export const mixUrlSchema = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .transform((value, ctx) => {
    if (!value) return null;
    const embed = mixEmbed(value);
    if (!embed) {
      ctx.addIssue({ code: "custom", message: MIX_URL_HINT });
      return z.NEVER;
    }
    return embed.url;
  });
