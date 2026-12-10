/**
 * Camelot ring (Canvas 2D): the wheel as DJs read it — 8 at the top, majors
 * (B) outside, minors (A) inside — glowing on the playing key, its
 * harmonic neighbours (±1, and the relative key) lit softer, everything
 * breathing with the beat; a ripple runs out from the ring on each beat and
 * the key sits large in the middle. Canvas 2D: crisp arcs and text at any
 * size, 24 shapes a frame; the glow is a radial gradient, not `shadowBlur`
 * (which is slow on software renderers).
 */
import type { Frame, PresetDefinition } from "@/lib/visualizer/engine";
import { mix } from "@/lib/visualizer/palette";

const parse = (label: string | null) => {
  const m = label?.match(/^(\d{1,2})([AB])$/);
  return m ? { n: Number(m[1]), letter: m[2] as "A" | "B" } : null;
};

/** 1 for the key itself, 0.5 for a harmonic neighbour, 0 otherwise. */
function relation(n: number, letter: "A" | "B", key: { n: number; letter: "A" | "B" } | null): number {
  if (!key) return 0;
  if (n === key.n && letter === key.letter) return 1;
  const step = Math.min((n - key.n + 12) % 12, (key.n - n + 12) % 12);
  return (letter === key.letter && step === 1) || (n === key.n && letter !== key.letter) ? 0.5 : 0;
}

export const wheel: PresetDefinition = {
  kind: "2d",
  create(canvas) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    let w = canvas.width;
    let h = canvas.height;
    let spin = 0;

    const segment = (cx: number, cy: number, inner: number, outer: number, a0: number, a1: number) => {
      ctx.beginPath();
      ctx.arc(cx, cy, outer, a0, a1);
      ctx.arc(cx, cy, inner, a1, a0, true);
      ctx.closePath();
    };

    return {
      resize(width, height) {
        w = width;
        h = height;
      },
      render(f: Frame) {
        const { palette, pulse, bands } = f;
        const k = f.intensity;
        const cx = w / 2;
        const cy = h / 2;
        const R = Math.min(w, h) * 0.36 * (1 + 0.03 * bands.bass * k);
        const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) / 2);
        bg.addColorStop(0, mix(palette.background, palette.primary, 0.1 + 0.12 * k * bands.bass));
        bg.addColorStop(1, "#030207");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        spin += f.dt * (0.015 + 0.04 * k) * (f.reducedMotion ? 0.3 : 1);
        const key = parse(f.camelot);
        const gap = 0.025;
        const rings = [
          { letter: "B" as const, inner: R * 0.78, outer: R },
          { letter: "A" as const, inner: R * 0.53, outer: R * 0.755 },
        ];
        // Glow behind the playing key first, so the segments sit on it.
        if (key) {
          const ring = rings.find((r) => r.letter === key.letter)!;
          const angle = (((key.n - 8 + 12) % 12) * Math.PI) / 6 - Math.PI / 2 + spin;
          const gx = cx + Math.cos(angle) * (ring.inner + ring.outer) / 2;
          const gy = cy + Math.sin(angle) * (ring.inner + ring.outer) / 2;
          const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, R * (0.45 + 0.25 * pulse * k));
          glow.addColorStop(0, `${palette.accent}${Math.round(90 + 110 * pulse * k).toString(16).padStart(2, "0")}`);
          glow.addColorStop(1, `${palette.accent}00`);
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, w, h);
        }
        for (const ring of rings) {
          for (let n = 1; n <= 12; n++) {
            const centre = (((n - 8 + 12) % 12) * Math.PI) / 6 - Math.PI / 2 + spin;
            const rel = relation(n, ring.letter, key);
            segment(cx, cy, ring.inner, ring.outer, centre - Math.PI / 12 + gap, centre + Math.PI / 12 - gap);
            if (rel === 1) ctx.fillStyle = mix(palette.accent, "#ffffff", 0.15 + 0.35 * pulse * k);
            else if (rel > 0) ctx.fillStyle = mix(palette.background, palette.primary, 0.55 + 0.3 * pulse * k);
            else ctx.fillStyle = mix(palette.background, palette.secondary, 0.18 + 0.12 * bands.lowMid * k);
            ctx.fill();
            ctx.fillStyle = rel === 1 ? "rgba(10,8,20,0.85)" : `rgba(255,255,255,${rel > 0 ? 0.85 : 0.4})`;
            ctx.font = `600 ${Math.round(R * 0.075)}px ui-sans-serif, system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            const mid = (ring.inner + ring.outer) / 2;
            ctx.fillText(`${n}${ring.letter}`, cx + Math.cos(centre) * mid, cy + Math.sin(centre) * mid);
          }
        }
        // A ripple from the ring on every beat.
        ctx.lineWidth = Math.max(1, R * 0.012);
        ctx.strokeStyle = mix(palette.background, palette.secondary, 0.9);
        ctx.globalAlpha = Math.max(0, 1 - f.phase) * 0.6 * k;
        ctx.beginPath();
        ctx.arc(cx, cy, R * (1.04 + 0.35 * f.phase), 0, Math.PI * 2);
        ctx.stroke();
        // Orbiting dots, lit by the highs.
        ctx.globalAlpha = 0.25 + 0.5 * bands.high * k;
        ctx.fillStyle = palette.accent;
        for (let i = 0; i < 48; i++) {
          const a = (i / 48) * Math.PI * 2 - spin * 2;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * R * 1.18, cy + Math.sin(a) * R * 1.18, Math.max(1, R * (0.006 + 0.008 * bands.high)), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        // The key, large, in the middle.
        ctx.fillStyle = mix(palette.accent, "#ffffff", 0.3);
        ctx.font = `700 ${Math.round(R * 0.3)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(f.camelot ?? "·", cx, cy - R * 0.03);
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.font = `500 ${Math.round(R * 0.07)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.fillText(`${Math.round(f.bpm)} BPM`, cx, cy + R * 0.2);
      },
      dispose() {},
    };
  },
};
