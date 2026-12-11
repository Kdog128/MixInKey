/** "4:00" from seconds: rounded to whole seconds first, so 239.6 s never reads "3:60". */
export function minutesSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Export file names: "Artist - Title (MixInKey Extended Edit) [124 BPM 8A].wav", safe on any OS. */
export function exportFileName({
  artist,
  title,
  kind,
  bpm,
  key,
}: {
  artist: string;
  title: string;
  kind: string;
  bpm: number | null;
  key: string | null;
}): string {
  const tag = [bpm != null ? `${Math.round(bpm * 10) / 10} BPM` : null, key].filter(Boolean).join(" ");
  const name = `${artist ? `${artist} - ` : ""}${title} (MixInKey ${kind})${tag ? ` [${tag}]` : ""}`;
  return `${name.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim()}.wav`;
}
