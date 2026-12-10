/**
 * The visualizer's presets by id. Each picks Canvas 2D or WebGL for what it
 * draws (the reasons are in each file): the Camelot ring and Minimal are
 * Canvas 2D (text, arcs, gradients), Cover particles and the Bass tunnel are
 * WebGL (thousands of points; a per-pixel field). The engine
 * (`lib/visualizer/engine.ts`) mounts them; ids and labels are in
 * `lib/visualizer/settings.ts`.
 */
import { minimal } from "@/components/visualizer/presets/minimal";
import { particles } from "@/components/visualizer/presets/particles";
import { tunnel } from "@/components/visualizer/presets/tunnel";
import { wheel } from "@/components/visualizer/presets/wheel";
import type { PresetDefinition } from "@/lib/visualizer/engine";
import type { PresetId } from "@/lib/visualizer/settings";

export const PRESET_DEFINITIONS: Record<PresetId, PresetDefinition> = { wheel, particles, tunnel, minimal };
