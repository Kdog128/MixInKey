/**
 * Supabase Realtime for crowd screens on other devices (browser only): a
 * broadcast channel scoped by the crowd token (`crowd:<token>`). The DJ
 * screen sends a "changed" nudge after each publish, so remote screens fetch
 * the new state at once instead of at their next poll; both sides track
 * presence, so the DJ screen counts remote screens. The server stays the
 * source of truth — a nudge carries no state — so anyone else on the channel
 * can cause a fetch at most, never show something.
 *
 * Only opened when the server says Realtime is available
 * (`lib/crowd/realtime-config.ts`: a configured project, never mock mode).
 * Not verified against a live project in this run (no Supabase keys in the
 * VM); the polling path carries the link either way.
 *
 * Key exports: `openCrowdRealtime`, `CrowdRealtime`.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface CrowdRealtime {
  /** DJ screen: tell crowd screens to fetch now. */
  nudge(): void;
  close(): void;
}

let client: SupabaseClient | null = null;

export function openCrowdRealtime(
  token: string,
  { role, id, onChanged, onScreens }: { role: "dj" | "crowd"; id: string; onChanged?: () => void; onScreens?: (screens: number) => void }
): CrowdRealtime | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;
  client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const realtime = client;
  const channel = realtime.channel(`crowd:${token}`, { config: { broadcast: { self: false }, presence: { key: `${role}:${id}` } } });
  channel.on("broadcast", { event: "changed" }, () => onChanged?.());
  channel.on("presence", { event: "sync" }, () => onScreens?.(Object.keys(channel.presenceState()).filter((k) => k.startsWith("crowd:")).length));
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") void channel.track({ role });
  });
  return {
    nudge: () => void channel.send({ type: "broadcast", event: "changed", payload: {} }),
    close: () => void realtime.removeChannel(channel),
  };
}
