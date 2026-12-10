/**
 * Mock-mode fixtures for the mashup finder (`MOCK_APIS=1`). Data only; used
 * by `mockMashupProviders` in `lib/mashups/providers.ts`.
 *
 * - `MOCK_TRAITS`: energy, instrumentalness and genres for the recs engine's
 *   fixture tracks (`lib/recs/mock/fixtures.ts`), which the mocked ReccoBeats
 *   doesn't know. Catalog tracks get theirs from the mocked ReccoBeats.
 * - `MOCK_VERSIONS`: the Spotify search results for those songs' versions.
 *
 * Picked so a 127 BPM 8A instrumental (the catalog's "Backroom Ritual") finds
 * acapellas in the same key, a vocal mix one key shift away (Night Bus
 * Theory, 3A → 8A with −1), a vocal track, and an instrumental with no vocal
 * to take (left out).
 */
import type { TrackTraits } from "@/lib/mashups/providers";

export const MOCK_TRAITS: Record<string, TrackTraits> = {
  "mock-dont-believe-it": { energy: 0.78, instrumentalness: 0.08, genres: ["tech house", "house"] },
  "mock-late-checkout": { energy: 0.74, instrumentalness: 0.62, genres: ["tech house"] },
  "mock-concrete-bloom": { energy: 0.66, instrumentalness: 0.12, genres: ["tech house", "deep house"] },
  "mock-night-bus-theory": { energy: 0.81, instrumentalness: 0.18, genres: ["tech house"] },
  "mock-warehouse-prayer": { energy: 0.7, instrumentalness: 0.04, genres: ["house"] },
  "mock-paper-satellites": { energy: 0.55, instrumentalness: 0.7, genres: ["deep house"] },
};

const version = (slug: string, name: string, artist: string) => ({ id: `mock-version-${slug}`, name, artist });

export const MOCK_VERSIONS = [
  version("dont-believe-it-acapella", "DON’T BELIEVE IT (Acapella)", "John Summit, Absolutely"),
  version("concrete-bloom-acapella", "Concrete Bloom (Acapella)", "Mara Vey"),
  version("concrete-bloom-instrumental", "Concrete Bloom (Instrumental)", "Mara Vey"),
  version("night-bus-theory-vocal", "Night Bus Theory (Vocal Mix)", "Oto Ferro"),
  version("warehouse-prayer-tool", "Warehouse Prayer (DJ Tool)", "Low Tide Club"),
  version("warehouse-prayer-dub", "Warehouse Prayer - Dub", "Low Tide Club"),
  version("late-checkout-tool", "Late Checkout (Tool)", "Kilo Harbor"),
];
