/**
 * The never-play / always-play lists on the server (`track_reactions` rows
 * with reaction `never` / `always` and no gig; see `model.ts`). Every query
 * is filtered by the visitor's client_id (the routes use the service key).
 *
 * `loadGraveyard` answers empty lists when the Dig tables aren't there yet
 * (logged once), so research, ranking and recommendations keep working
 * before the migration; `setTrackMark` throws `DigError("needs_migration")`
 * then, like every Dig write.
 *
 * Used by `app/api/graveyard`, research (`lib/dig/research.ts`,
 * `refill.ts`, `bench.ts`) and `app/api/plan/candidates`. Key exports:
 * `loadGraveyard`, `setTrackMark`, `MarkInput`.
 */
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { fail, type Db } from "@/lib/dig/store";
import { emptyGraveyard, markKey, readMarks, type GraveyardLists, type MarkContext, type MarkableTrack, type TrackList } from "@/lib/graveyard/model";

const MARK_COLUMNS = "reaction, spotify_id, track_key, title, artist, context, track, created_at";

export async function loadGraveyard(db: Pick<Db, "from">, clientId: string): Promise<GraveyardLists> {
  const { data, error } = await db
    .from("track_reactions")
    .select(MARK_COLUMNS)
    .eq("client_id", clientId)
    .in("reaction", ["never", "always"])
    .order("created_at", { ascending: true });
  if (error) {
    if (isMissingSchemaError(error)) {
      warnMissingSchemaOnce("dig", error);
      return emptyGraveyard();
    }
    fail(error, "load the never/always lists");
  }
  return readMarks((data ?? []) as Record<string, unknown>[]);
}

export interface MarkInput {
  track: MarkableTrack & Record<string, unknown>;
  list: TrackList | null;
  context: MarkContext;
}

/**
 * Puts the track on one list (taking it off the other), or clears its mark
 * with `list: null`; answers the new lists. The new mark is written before
 * the old ones go, and the old ones go in one delete, so a failure never
 * leaves the track with no mark: a failed insert changes nothing, and if the
 * delete then fails the newer mark still wins (`readMarks`).
 */
export async function setTrackMark(db: Pick<Db, "from">, clientId: string, { track, list, context }: MarkInput): Promise<GraveyardLists> {
  const trackKey = markKey(track);
  const spotifyId = track.spotify_id || null;
  const marks = () => db.from("track_reactions").select("id").eq("client_id", clientId).in("reaction", ["never", "always"]);
  const found = await Promise.all([marks().eq("track_key", trackKey), ...(spotifyId ? [marks().eq("spotify_id", spotifyId)] : [])]);
  const older = new Set<string>();
  for (const { data, error } of found) {
    if (error) fail(error, "read the mark");
    for (const row of (data ?? []) as { id: string }[]) older.add(row.id);
  }
  if (list) {
    const { error } = await db.from("track_reactions").insert({
      client_id: clientId,
      gig_id: null,
      context,
      reaction: list,
      spotify_id: spotifyId,
      track_key: trackKey,
      title: track.title,
      artist: track.artist,
      track,
    });
    if (error) fail(error, "save the mark");
  }
  if (older.size > 0) {
    const { error } = await db.from("track_reactions").delete().eq("client_id", clientId).in("id", [...older]);
    if (error) {
      // Saved: the new mark is the newest, so it's the one that counts; the older rows go next time.
      if (list) console.warn("[graveyard] Couldn't clear the older marks:", error.message);
      else fail(error, "clear the mark");
    }
  }
  return loadGraveyard(db, clientId);
}
