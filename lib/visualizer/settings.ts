/**
 * What the visualizer shows and listens to: the preset, the audio source
 * (in priority order: microphone / line-in, preview playback, the BPM
 * clock), the input device and photosensitivity-safe mode (on by default).
 * Pure; Perform mode keeps the DJ's choice per browser and sends it to the
 * crowd screen with the set's state (`lib/crowd/protocol.ts`).
 *
 * Key exports: `PRESET_IDS`, `PresetId`, `PRESETS`, `AUDIO_SOURCES`,
 * `AudioSourceId`, `AUDIO_SOURCE_LABELS`, `VisualizerSettings`,
 * `DEFAULT_VISUALIZER`, `parseVisualizerSettings`.
 */

export const PRESET_IDS = ["wheel", "particles", "tunnel", "minimal"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export const PRESETS: Record<PresetId, { label: string; hint: string }> = {
  wheel: { label: "Camelot ring", hint: "The wheel glows on the playing key; its neighbours breathe with the beat." },
  particles: { label: "Cover particles", hint: "A drifting field in the cover's colours; the kick pushes it outward." },
  tunnel: { label: "Bass tunnel", hint: "Rings rush toward the crowd; the bass sets the speed and the glow." },
  minimal: { label: "Minimal", hint: "Slow colour and one soft ring. Nothing flashes, even with safe mode off." },
};

/** Priority order: the room's own sound first, then a preview, then the clock alone. */
export const AUDIO_SOURCES = ["mic", "preview", "clock"] as const;
export type AudioSourceId = (typeof AUDIO_SOURCES)[number];

export const AUDIO_SOURCE_LABELS: Record<AudioSourceId, { label: string; hint: string }> = {
  mic: { label: "Microphone / line-in", hint: "Reacts to the set coming out of the mixer or the room." },
  preview: { label: "Preview playback", hint: "Plays the track's 30-second preview here, for testing away from the decks." },
  clock: { label: "BPM clock", hint: "No audio: pulses on the playing track's BPM from when it started. Tap to line up the beat." },
};

export interface VisualizerSettings {
  preset: PresetId;
  source: AudioSourceId;
  /** The microphone / line-in to use on this device; null for the default. */
  deviceId: string | null;
  /** Photosensitivity-safe mode: no flashing faster than 3 times a second. */
  safe: boolean;
}

export const DEFAULT_VISUALIZER: VisualizerSettings = { preset: "wheel", source: "clock", deviceId: null, safe: true };

/** Settings from storage or a message: anything unknown falls back to the default (safe mode stays on unless it is exactly false). */
export function parseVisualizerSettings(value: unknown): VisualizerSettings {
  const v = (value && typeof value === "object" ? value : {}) as Partial<Record<keyof VisualizerSettings, unknown>>;
  return {
    preset: PRESET_IDS.includes(v.preset as PresetId) ? (v.preset as PresetId) : DEFAULT_VISUALIZER.preset,
    source: AUDIO_SOURCES.includes(v.source as AudioSourceId) ? (v.source as AudioSourceId) : DEFAULT_VISUALIZER.source,
    deviceId: typeof v.deviceId === "string" && v.deviceId ? v.deviceId : null,
    safe: v.safe !== false,
  };
}
