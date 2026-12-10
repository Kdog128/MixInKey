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
