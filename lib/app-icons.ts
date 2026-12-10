/**
 * Named icons for the nav and the DJ set cycle, so data modules
 * (`lib/cycle.ts`, `lib/nav-items.ts`) can name an icon without importing
 * React. Rendered by the sidebar, the phone nav and the 404 page.
 *
 * Key exports: `APP_ICONS`, `AppIconName`.
 */
import {
  AudioLines,
  AudioWaveform,
  Blend,
  Calendar,
  Clock,
  Disc3,
  Headphones,
  Heart,
  LayoutGrid,
  ListMusic,
  MapPin,
  PackageCheck,
  Radio,
  Shovel,
  SlidersHorizontal,
  Star,
  type LucideIcon,
} from "lucide-react";

export const APP_ICONS = {
  headphones: Headphones,
  "disc-3": Disc3,
  "list-music": ListMusic,
  heart: Heart,
  radio: Radio,
  clock: Clock,
  shovel: Shovel,
  "audio-lines": AudioLines,
  "package-check": PackageCheck,
  star: Star,
  "layout-grid": LayoutGrid,
  "sliders-horizontal": SlidersHorizontal,
  "audio-waveform": AudioWaveform,
  "map-pin": MapPin,
  calendar: Calendar,
  blend: Blend,
} satisfies Record<string, LucideIcon>;

export type AppIconName = keyof typeof APP_ICONS;
