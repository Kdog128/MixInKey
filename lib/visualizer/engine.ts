/**
 * The visualizer engine (browser only): one animation loop that reads the
 * audio, finds the beat, renders the chosen preset and keeps the result
 * photosensitivity-safe and at frame rate. React hosts it in
 * `components/visualizer/visualizer.tsx`; the presets live in
 * `components/visualizer/presets/`.
 *
 * Every frame:
 * 1. Audio: with an analyser (microphone or preview), its dB levels → bass /
 *    low-mid / high (`bandLevels`, normalized by a slow automatic gain so a
 *    quiet room and a loud club both fill the range) and the kick's spectral
 *    flux → `OnsetDetector`. Without one (the BPM clock source) the bands are
 *    drawn from the beat itself so the visuals still breathe.
 * 2. Beat: `BeatTracker` — the scene's clock (the playing track's BPM from
 *    its start, or a tap) pulled into line by reliable onsets, on its own
 *    when they aren't.
 * 3. Colour and intensity from the set's energy curve (`palette.ts`).
 * 4. The preset renders a `Frame` into its canvas (2D or WebGL; a fresh
 *    canvas when the kind changes; a WebGL preset falls back to Minimal when
 *    the browser has no WebGL).
 * 5. Safe mode: the frame is drawn into a 16 × 9 probe (a mipmapped
 *    downscale, so each probe pixel is an average), its luminance per region
 *    goes through `FlashGuard`, and a black overlay dims the frame by the
 *    gain it returns — the same frame, before it is shown.
 * 6. `FrameGovernor` watches frame times and lowers the render scale and
 *    detail when frames slip (and raises them again).
 *
 * Stats (fps, frame times, beat source, limiter counts, render cost) are
 * mirrored onto the host element's `data-*` attributes twice a second for
 * the e2e tests and the measurements in the phase report.
 *
 * Key exports: `VisualizerEngine`, `Frame`, `Preset`, `PresetDefinition`,
 * `EngineScene`, `EngineStats`.
 */
import type { ArcPhase } from "@/lib/arc-colors";
import { BeatTracker, type BeatSource } from "@/lib/visualizer/beat";
import { beatPulse, clockPhase, trackClock, type BeatClock } from "@/lib/visualizer/clock";
import { analyserLevels, bandLevels, OnsetDetector, spectralFlux, type Bands } from "@/lib/visualizer/dsp";
import { energyPalette, intensity, type Palette } from "@/lib/visualizer/palette";
import { FrameGovernor, renderSize, type FrameStats } from "@/lib/visualizer/perf";
import { dimAlpha, FlashGuard, frameRegions, type FlashStats } from "@/lib/visualizer/safety";
import type { PresetId } from "@/lib/visualizer/settings";

export interface Frame {
  /** Epoch ms. */
  at: number;
  /** Seconds since the engine started, and since the last frame (at most 0.1). */
  t: number;
  dt: number;
  width: number;
  height: number;
  /** 0–1, fast attack and slow release. */
  bands: Bands;
  level: number;
  onset: boolean;
  beat: boolean;
  /** 0 on the beat → 1; `pulse` peaks on the beat and decays. */
  phase: number;
  pulse: number;
  bpm: number;
  beatSource: BeatSource;
  energy: number;
  arcPhase: ArcPhase;
  /** How hard to move, 0.14–1 (`palette.ts`). */
  intensity: number;
  palette: Palette;
  /** The cover's colours (may be empty). */
  cover: string[];
  camelot: string | null;
  /** Share of particles / detail the governor allows. */
  detail: number;
  reducedMotion: boolean;
}

export interface Preset {
  render(frame: Frame): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface PresetDefinition {
  kind: "2d" | "webgl";
  /** Null when the canvas can't give the context (no WebGL). */
  create(canvas: HTMLCanvasElement): Preset | null;
}

export interface EngineScene {
  preset: PresetId;
  /** The set's beat; null before the set starts (a calm default clock runs). */
  clock: BeatClock | null;
  camelot: string | null;
  energy: number;
  phase: ArcPhase;
  cover: string[];
  safe: boolean;
  reducedMotion: boolean;
}

export interface EngineStats extends FrameStats {
  preset: PresetId;
  /** A WebGL preset is showing Minimal because the browser has no WebGL. */
  fallback: boolean;
  beatSource: BeatSource;
  confidence: number;
  bpm: number;
  audio: boolean;
  /** Mean CPU ms per frame in the preset's render and in the safety probe. */
  renderMs: number;
  guardMs: number;
  width: number;
  height: number;
  flashes: FlashStats | null;
}

const PROBE_W = 16;
const PROBE_H = 9;
const KICK_HZ = 150;

const DEFAULT_SCENE: EngineScene = { preset: "wheel", clock: null, camelot: null, energy: 0.25, phase: "building", cover: [], safe: true, reducedMotion: false };

/** Slow automatic gain per band: tracks the room's floor and ceiling so the visuals use the whole range. */
class Agc {
  private floor = 0.3;
  private ceil = 0.7;
  apply(v: number): number {
    this.floor = v < this.floor ? this.floor + (v - this.floor) * 0.05 : this.floor + (v - this.floor) * 0.0015;
    this.ceil = v > this.ceil ? this.ceil + (v - this.ceil) * 0.3 : this.ceil + (v - this.ceil) * 0.002;
    const span = Math.max(0.08, this.ceil - this.floor);
    return Math.max(0, Math.min(1, (v - this.floor) / span));
  }
}

const now = () => performance.timeOrigin + performance.now();

export class VisualizerEngine {
  private scene: EngineScene = DEFAULT_SCENE;
  private canvas: HTMLCanvasElement | null = null;
  private kind: "2d" | "webgl" | null = null;
  private preset: Preset | null = null;
  private fallback = false;
  private readonly overlay: HTMLDivElement;
  private readonly probe: CanvasRenderingContext2D | null;
  private guard = new FlashGuard();
  private readonly governor = new FrameGovernor();
  private tracker: BeatTracker;
  private readonly detector = new OnsetDetector();
  private analyser: AnalyserNode | null = null;
  private bytes = new Uint8Array(0);
  private levels = new Float32Array(0);
  private previous = new Float32Array(0);
  private readonly agc = { bass: new Agc(), lowMid: new Agc(), high: new Agc() };
  private bands: Bands = { bass: 0, lowMid: 0, high: 0 };
  private raf = 0;
  private started = 0;
  private lastFrame = 0;
  private cssSize = { width: 1, height: 1 };
  private size = { width: 1, height: 1 };
  private readonly resizeObserver: ResizeObserver;
  private cost = { render: 0, guard: 0, frames: 0 };
  private last: { beatSource: BeatSource; confidence: number; bpm: number } = { beatSource: "clock", confidence: 0, bpm: 124 };
  private statsTimer = 0;

  constructor(
    private readonly host: HTMLElement,
    private readonly presets: Record<PresetId, PresetDefinition>
  ) {
    this.tracker = new BeatTracker(trackClock(null, now()), now());
    this.overlay = document.createElement("div");
    Object.assign(this.overlay.style, { position: "absolute", inset: "0", background: "#000", opacity: "0", pointerEvents: "none" });
    host.appendChild(this.overlay);
    const probe = document.createElement("canvas");
    probe.width = PROBE_W;
    probe.height = PROBE_H;
    // Left GPU-backed: the downscale stays on the GPU and only 16 × 9 pixels are read back. Mipmapped
    // smoothing averages each region instead of sampling a few pixels of it.
    this.probe = probe.getContext("2d");
    if (this.probe) {
      this.probe.imageSmoothingEnabled = true;
      this.probe.imageSmoothingQuality = "medium";
    }
    this.resizeObserver = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      this.cssSize = { width: Math.max(1, width), height: Math.max(1, height) };
      this.applySize();
    });
    this.resizeObserver.observe(host);
  }

  setScene(next: Partial<EngineScene>): void {
    const previous = this.scene;
    this.scene = { ...previous, ...next };
    if (next.clock !== undefined && !sameClock(next.clock, previous.clock)) {
      this.tracker.setClock(next.clock ?? trackClock(null, now()), now());
    }
    if (next.safe === true && !previous.safe) this.guard = new FlashGuard();
    if (next.safe === false) this.overlay.style.opacity = "0";
    if (next.preset && (next.preset !== previous.preset || !this.preset)) this.mount(next.preset);
  }

  /** A tap: the beat lands here, now. */
  tap(clock: BeatClock): void {
    this.tracker.setClock(clock, now(), { force: true });
  }

  setAnalyser(analyser: AnalyserNode | null): void {
    this.analyser = analyser;
    const bins = analyser?.frequencyBinCount ?? 0;
    this.bytes = new Uint8Array(bins);
    this.levels = new Float32Array(bins);
    this.previous = new Float32Array(bins);
    this.detector.reset();
  }

  start(): void {
    if (this.raf) return;
    if (!this.preset) this.mount(this.scene.preset);
    this.started ||= performance.now();
    this.lastFrame = 0;
    this.raf = requestAnimationFrame(this.loop);
    this.statsTimer = window.setInterval(() => this.publishStats(), 500);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearInterval(this.statsTimer);
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  /** A tab coming back isn't a slow frame: the frame clock starts again. */
  private onVisibility = () => {
    this.lastFrame = 0;
  };

  destroy(): void {
    this.stop();
    this.resizeObserver.disconnect();
    this.preset?.dispose();
    this.canvas?.remove();
    this.overlay.remove();
  }

  stats(): EngineStats {
    const frames = this.governor.stats();
    const n = Math.max(1, this.cost.frames);
    return {
      ...frames,
      preset: this.scene.preset,
      fallback: this.fallback,
      ...this.last,
      audio: this.analyser != null,
      renderMs: Math.round((this.cost.render / n) * 100) / 100,
      guardMs: Math.round((this.cost.guard / n) * 100) / 100,
      width: this.size.width,
      height: this.size.height,
      flashes: this.scene.safe ? { ...this.guard.stats } : null,
    };
  }

  private mount(id: PresetId) {
    const wanted = this.presets[id];
    const build = (definition: PresetDefinition) => {
      // A WebGL preset always gets a fresh canvas: the last one's context is released on dispose (browsers cap live contexts).
      if (!this.canvas || this.kind !== definition.kind || definition.kind === "webgl") {
        this.preset?.dispose();
        this.preset = null;
        this.canvas?.remove();
        const canvas = document.createElement("canvas");
        Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block" });
        canvas.setAttribute("aria-hidden", "true");
        this.host.insertBefore(canvas, this.overlay);
        this.canvas = canvas;
        this.kind = definition.kind;
      } else this.preset?.dispose();
      this.preset = definition.create(this.canvas);
      return this.preset;
    };
    this.fallback = false;
    if (!build(wanted)) {
      this.fallback = true;
      this.kind = null;
      build(this.presets.minimal);
    }
    this.applySize();
  }

  private applySize() {
    const { width, height } = renderSize(this.cssSize.width, this.cssSize.height, window.devicePixelRatio || 1, this.governor.quality);
    this.size = { width, height };
    if (this.canvas && (this.canvas.width !== width || this.canvas.height !== height)) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.preset?.resize(width, height);
  }

  private readAudio(at: number, pulse: number, t: number): { onset: boolean; raw: Bands } {
    const analyser = this.analyser;
    if (!analyser) {
      // The clock alone: the bands breathe with the beat.
      return {
        onset: false,
        raw: { bass: 0.15 + 0.75 * pulse, lowMid: 0.35 + 0.25 * beatPulse(Math.max(0, (t % 1) - 0.5), 3), high: 0.25 + 0.2 * (0.5 + 0.5 * Math.sin(t * 1.7)) },
      };
    }
    analyser.getByteFrequencyData(this.bytes);
    analyserLevels(this.bytes, this.levels);
    const binHz = analyser.context.sampleRate / analyser.fftSize;
    const flux = spectralFlux(this.previous, this.levels, Math.ceil(KICK_HZ / binHz));
    this.previous.set(this.levels);
    const bands = bandLevels(this.levels, binHz);
    const onset = this.detector.push(flux, at).onset;
    return { onset, raw: { bass: this.agc.bass.apply(bands.bass), lowMid: this.agc.lowMid.apply(bands.lowMid), high: this.agc.high.apply(bands.high) } };
  }

  private loop = (time: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const at = performance.timeOrigin + time;
    const interval = this.lastFrame ? time - this.lastFrame : 0;
    this.lastFrame = time;
    if (interval && this.governor.push(interval)) this.applySize();
    const t = (time - this.started) / 1000;
    const dt = Math.min(0.1, interval / 1000 || 1 / 60);

    const { scene } = this;
    const sharp = scene.reducedMotion ? 3 : 4 + 6 * scene.energy;
    const { onset, raw } = this.readAudio(at, beatPulse(clockPhase(this.tracker.clock, at), sharp), t);
    const beat = this.tracker.update(at, onset);
    for (const band of ["bass", "lowMid", "high"] as const) {
      const v = raw[band];
      const cur = this.bands[band];
      this.bands[band] = cur + (v - cur) * (v > cur ? 0.6 : 0.12);
    }
    this.last = { beatSource: beat.source, confidence: Math.round(beat.confidence * 100) / 100, bpm: Math.round(beat.bpm * 10) / 10 };

    const frame: Frame = {
      at,
      t,
      dt,
      width: this.size.width,
      height: this.size.height,
      bands: { ...this.bands },
      level: (this.bands.bass + this.bands.lowMid + this.bands.high) / 3,
      onset,
      beat: beat.beat,
      phase: beat.phase,
      pulse: beatPulse(beat.phase, sharp),
      bpm: beat.bpm,
      beatSource: beat.source,
      energy: scene.energy,
      arcPhase: scene.phase,
      intensity: intensity(scene.energy, scene.phase, { reducedMotion: scene.reducedMotion, safe: scene.safe }),
      palette: energyPalette(scene.energy, scene.phase),
      cover: scene.cover,
      camelot: scene.camelot,
      detail: this.governor.quality.detail,
      reducedMotion: scene.reducedMotion,
    };

    const t0 = performance.now();
    this.preset?.render(frame);
    const t1 = performance.now();
    if (scene.safe && this.probe && this.canvas) {
      this.probe.drawImage(this.canvas, 0, 0, PROBE_W, PROBE_H);
      const regions = frameRegions(this.probe.getImageData(0, 0, PROBE_W, PROBE_H).data, PROBE_W, PROBE_H);
      this.overlay.style.opacity = String(dimAlpha(this.guard.gain(regions, at)));
    }
    const t2 = performance.now();
    this.cost.render += t1 - t0;
    this.cost.guard += t2 - t1;
    this.cost.frames++;
    if (this.cost.frames > 240) this.cost = { render: this.cost.render / 2, guard: this.cost.guard / 2, frames: this.cost.frames / 2 };
  };

  private publishStats() {
    const s = this.stats();
    const d = this.host.dataset;
    d.preset = s.preset;
    d.fps = String(s.fps);
    d.frameMs = String(s.meanMs);
    d.p95Ms = String(s.p95Ms);
    d.quality = String(s.level);
    d.beatSource = s.beatSource;
    d.bpm = String(s.bpm);
    d.audio = String(s.audio);
    d.renderMs = String(s.renderMs);
    d.guardMs = String(s.guardMs);
    d.size = `${s.width}x${s.height}`;
    d.fallback = String(s.fallback);
    d.flashesMax = s.flashes ? String(s.flashes.maxFlashesPerSecond) : "off";
    d.limited = s.flashes ? String(s.flashes.limited) : "off";
    d.frames = s.flashes ? String(s.flashes.frames) : "off";
  }
}

function sameClock(a: BeatClock | null | undefined, b: BeatClock | null | undefined): boolean {
  return a === b || (a != null && b != null && a.bpm === b.bpm && a.origin === b.origin);
}
