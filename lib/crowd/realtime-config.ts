/**
 * Whether crowd screens on other devices also sync over Supabase Realtime
 * (server side, so the browser never guesses): only with a Supabase project
 * configured for the browser (`NEXT_PUBLIC_SUPABASE_URL` + anon key) and
 * never in mock mode, which must not touch a real project. The routes pass
 * the answer to both screens; without it they poll.
 *
 * Key exports: `crowdRealtimeAvailable`.
 */
import { isMockMode } from "@/lib/mock/env";

export function crowdRealtimeAvailable(): boolean {
  if (isMockMode()) return false;
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim());
}
