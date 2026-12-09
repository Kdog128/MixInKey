/**
 * Minimal (Canvas 2D), the strobe-safe preset: a slow two-colour wash in the
 * set's palette and one soft ring that breathes with the beat by a few
 * percent. Its brightness moves far less than a flash's 10% luminance step
 * by design, so it never flashes even with safe mode off; it is also what a
 * WebGL preset falls back to without WebGL. Canvas 2D: two gradients and a
 * ring, nothing for a GPU pipeline to win.
 */
import type { Frame, PresetDefinition } from "@/lib/visualizer/engine";
import { mix } from "@/lib/visualizer/palette";

export const minimal: PresetDefinition = {
  kind: "2d",
  create(canvas) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    let w = canvas.width;
    let h = canvas.height;
    let drift = 0;
    return {
      resize(width, height) {
        w = width;
        h = height;
      },
      render(f: Frame) {
        const { palette } = f;
        drift += f.dt * (f.reducedMotion ? 0.01 : 0.03);
        const a = drift * Math.PI * 2;
        const dx = (Math.cos(a) * w) / 2;
        const dy = (Math.sin(a) * h) / 2;
        const wash = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
        wash.addColorStop(0, mix(palette.background, palette.primary, 0.22));
        wash.addColorStop(1, mix(palette.background, palette.secondary, 0.16));
        ctx.fillStyle = wash;
        ctx.fillRect(0, 0, w, h);

        const cx = w / 2;
        const cy = h / 2;
        const R = Math.min(w, h) * 0.28 * (1 + 0.035 * f.pulse * f.intensity);
        const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.6);
        halo.addColorStop(0, `${palette.primary}${Math.round(26 + 14 * f.pulse * f.intensity).toString(16).padStart(2, "0")}`);
        halo.addColorStop(1, `${palette.primary}00`);
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);
        ctx.lineWidth = Math.max(1, R * 0.018);
        ctx.strokeStyle = mix(palette.background, palette.accent, 0.55);
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.stroke();
      },
      dispose() {},
    };
  },
};
