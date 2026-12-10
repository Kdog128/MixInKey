/**
 * Favorite tracks: localStorage (`dj-companion-favorites`) synced to the
 * per-visitor `favorites` table through `/api/favorites`. Stored rows of any
 * age are read through the shared track model (`lib/track.ts`).
 *
 * Used by the search box (heart + favorites filter), the Favorites and
 * Recommendations pages and the Set Planner track list. Key exports:
 * `FavoriteTrack`, `FavoriteTrackInput`, `hydrateFavoritesFromServer`,
 * `getFavorites`, `setFavorites`, `isFavorite`, `saveFavorite`,
 * `removeFavorite`, `toggleFavorite`, `enrichFavoritesWithImages`,
 * `enrichFavoritesWithAnalysis`.
 */
import { emptyTrack, normalizeTrack } from "@/lib/track";
import { visitorFetch, visitorRequestHeaders } from "@/lib/visitor-id";

export interface FavoriteTrack {
  name: string;
  artist: string;
  spotify_id: string;
  bpm: number | null;
  key: string | null;
  camelot: string | null;
  image: string | null;
  saved_at: string;
}

const STORAGE_KEY = "dj-companion-favorites";

/** Payload when saving or toggling a favorite (camelot optional — enriched later). */
export type FavoriteTrackInput = Omit<FavoriteTrack, "saved_at" | "camelot"> & {
  camelot?: string | null;
};

type StoredFavorite = Partial<FavoriteTrack> & {
  spotify_id: string;
  artwork_url?: string | null;
};

/** Legacy rows may carry `artwork_url` instead of `image`, or no `saved_at`. */
function normalizeFavorite(raw: StoredFavorite): FavoriteTrack {
  const track = normalizeTrack(raw) ?? emptyTrack();
  return {
    name: track.title,
    artist: track.artist,
    spotify_id: track.spotify_id ?? raw.spotify_id,
    bpm: track.bpm,
    key: track.musical_key,
    camelot: track.camelot,
    image: track.artwork_url,
    saved_at: raw.saved_at ?? new Date().toISOString(),
  };
}

function readFavorites(): FavoriteTrack[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as StoredFavorite[]).map(normalizeFavorite)
      : [];
  } catch {
    return [];
  }
}

function writeFavorites(favorites: FavoriteTrack[], persistRemote = true): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
  if (persistRemote) persistFavoritesToServer(favorites);
}

function persistFavoritesToServer(favorites: FavoriteTrack[]): void {
  if (typeof window === "undefined") return;
  void visitorFetch("/api/favorites", {
    method: "PUT",
    headers: visitorRequestHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ tracks: favorites }),
  }).catch((err) => {
    console.warn("[favorites] Failed to sync:", err);
  });
}

function mergeFavorites(server: FavoriteTrack[], local: FavoriteTrack[]): FavoriteTrack[] {
  const byId = new Map<string, FavoriteTrack>();
  for (const track of server) byId.set(track.spotify_id, track);
  for (const track of local) {
    const existing = byId.get(track.spotify_id);
    if (!existing) {
      byId.set(track.spotify_id, track);
      continue;
    }
    const localSaved = Date.parse(track.saved_at);
    const serverSaved = Date.parse(existing.saved_at);
    if (
      Number.isFinite(localSaved) &&
      (!Number.isFinite(serverSaved) || localSaved >= serverSaved)
    ) {
      byId.set(track.spotify_id, { ...existing, ...track });
    }
  }
  return [...byId.values()].sort((a, b) => {
    const aTime = Date.parse(a.saved_at);
    const bTime = Date.parse(b.saved_at);
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  });
}

let hydrateInflight: Promise<FavoriteTrack[]> | null = null;
let hydrated = false;

export async function hydrateFavoritesFromServer(): Promise<FavoriteTrack[]> {
  if (hydrated && !hydrateInflight) return readFavorites();
  if (hydrateInflight) return hydrateInflight;

  hydrateInflight = (async () => {
    const local = readFavorites();
    try {
      const res = await visitorFetch("/api/favorites");
      const data = (await res.json()) as { tracks?: StoredFavorite[] };
      if (!res.ok || !Array.isArray(data.tracks)) {
        return local;
      }

      const server = data.tracks.map(normalizeFavorite);
      if (server.length === 0) {
        if (local.length > 0) persistFavoritesToServer(local);
        return local;
      }

      const merged = mergeFavorites(server, local);
      writeFavorites(merged, true);
      return merged;
    } catch {
      return local;
    } finally {
      hydrated = true;
      hydrateInflight = null;
    }
  })();

  return hydrateInflight;
}

export function getFavorites(): FavoriteTrack[] {
  return readFavorites();
}

export function setFavorites(favorites: FavoriteTrack[]): FavoriteTrack[] {
  const normalized = favorites.map(normalizeFavorite);
  writeFavorites(normalized);
  return normalized;
}

export function isFavorite(spotifyId: string): boolean {
  return readFavorites().some((t) => t.spotify_id === spotifyId);
}

export function saveFavorite(track: FavoriteTrackInput): FavoriteTrack[] {
  const existing = readFavorites().find((t) => t.spotify_id === track.spotify_id);
  const image = track.image?.trim() || existing?.image?.trim() || null;
  const entry: FavoriteTrack = {
    ...track,
    camelot: track.camelot ?? existing?.camelot ?? null,
    image,
    saved_at: new Date().toISOString(),
  };
  const favorites = readFavorites().filter((t) => t.spotify_id !== track.spotify_id);
  favorites.unshift(entry);
  writeFavorites(favorites);
  return favorites;
}

export function removeFavorite(spotifyId: string): FavoriteTrack[] {
  const favorites = readFavorites().filter((t) => t.spotify_id !== spotifyId);
  writeFavorites(favorites);
  return favorites;
}

export function toggleFavorite(track: FavoriteTrackInput): {
  favorites: FavoriteTrack[];
  favorited: boolean;
} {
  if (isFavorite(track.spotify_id)) {
    return { favorites: removeFavorite(track.spotify_id), favorited: false };
  }
  return { favorites: saveFavorite(track), favorited: true };
}

export async function enrichFavoritesWithImages(
  favorites: FavoriteTrack[]
): Promise<FavoriteTrack[]> {
  const missingIds = favorites
    .filter((favorite) => !favorite.image?.trim())
    .map((favorite) => favorite.spotify_id);
  if (missingIds.length === 0) return favorites;

  try {
    const res = await fetch("/api/tracks/metadata", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spotify_ids: missingIds }),
    });
    const data = (await res.json()) as {
      tracks?: Record<string, { image?: string | null }>;
    };
    if (!res.ok || !data.tracks) return favorites;

    let changed = false;
    const enriched = favorites.map((favorite) => {
      const image = data.tracks?.[favorite.spotify_id]?.image?.trim();
      if (!image || favorite.image?.trim()) return favorite;
      changed = true;
      return { ...favorite, image };
    });

    return changed ? setFavorites(enriched) : favorites;
  } catch {
    return favorites;
  }
}

export async function enrichFavoritesWithAnalysis(
  favorites: FavoriteTrack[]
): Promise<FavoriteTrack[]> {
  const spotifyIds = favorites.map((favorite) => favorite.spotify_id);
  if (spotifyIds.length === 0) return favorites;

  try {
    const res = await fetch("/api/tracks/analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spotify_ids: spotifyIds }),
    });
    const data = (await res.json()) as {
      tracks?: Record<
        string,
        {
          bpm?: number | null;
          musical_key?: string | null;
          camelot_label?: string | null;
        }
      >;
    };
    if (!res.ok || !data.tracks) return favorites;

    let changed = false;
    const enriched = favorites.map((favorite) => {
      const cached = data.tracks?.[favorite.spotify_id];
      if (!cached) return favorite;

      const next: FavoriteTrack = { ...favorite };
      if (cached.bpm != null) {
        if (next.bpm !== cached.bpm) changed = true;
        next.bpm = cached.bpm;
      }
      if (cached.musical_key != null) {
        if (next.key !== cached.musical_key) changed = true;
        next.key = cached.musical_key;
      }
      if (cached.camelot_label != null) {
        if (next.camelot !== cached.camelot_label) changed = true;
        next.camelot = cached.camelot_label;
      }

      return next;
    });

    return changed ? setFavorites(enriched) : favorites;
  } catch {
    return favorites;
  }
}
