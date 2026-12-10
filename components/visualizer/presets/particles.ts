/**
 * Cover particles (WebGL): thousands of soft points in the playing track's
 * cover colours (leaned toward the set's phase colour), swirling slowly and
 * pushed outward by the kick. Every particle's position is computed in the
 * vertex shader from its index and the time, so the CPU sends a handful of
 * numbers a frame however many points there are — the reason this one is
 * WebGL: Canvas 2D would draw each point by hand. The governor's `detail`
 * sets how many are drawn.
 */
import { fullscreenTriangle, glContext, program, uniforms, vec3 } from "@/components/visualizer/presets/gl";
import type { Frame, PresetDefinition } from "@/lib/visualizer/engine";
import { blendPalette, mix } from "@/lib/visualizer/palette";

const MAX_PARTICLES = 9000;
const COLORS = 5;

const VERTEX = `
attribute float a_seed;
uniform float u_time, u_push, u_pulse, u_intensity, u_size, u_aspect, u_swirl;
uniform vec3 u_colors[${COLORS}];
varying vec3 v_color;
varying float v_alpha;
float hash(float n) { return fract(sin(n) * 43758.5453123); }
void main() {
  float h1 = hash(a_seed * 1.17 + 0.1);
  float h2 = hash(a_seed * 2.31 + 0.7);
  float h3 = hash(a_seed * 3.73 + 1.3);
  float speed = 0.3 + h3;
  float angle = h1 * 6.2831853 + u_swirl * speed * (0.6 + 0.8 * h2);
  float radius = sqrt(h2) * 1.15;
  radius *= 0.82 + 0.3 * u_push * (0.4 + 0.6 * h3);
  radius += 0.025 * sin(u_time * speed * 1.7 + a_seed);
  vec2 p = vec2(cos(angle), sin(angle)) * radius;
  p.x /= u_aspect;
  gl_Position = vec4(p, 0.0, 1.0);
  gl_PointSize = u_size * (0.6 + 1.6 * h1) * (1.0 + 0.5 * u_pulse * u_intensity);
  int idx = int(floor(hash(a_seed * 5.9) * float(${COLORS})));
  vec3 c = u_colors[0];
  for (int i = 1; i < ${COLORS}; i++) if (i == idx) c = u_colors[i];
  v_color = c;
  v_alpha = (0.35 + 0.45 * h2) * (0.55 + 0.45 * u_intensity);
}`;

const FRAGMENT = `
precision mediump float;
varying vec3 v_color;
varying float v_alpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float fall = smoothstep(0.5, 0.0, length(d));
  gl_FragColor = vec4(v_color * fall * v_alpha, 1.0);
}`;

const BACK_VERTEX = `attribute vec2 a_position; varying vec2 v_uv; void main() { v_uv = a_position; gl_Position = vec4(a_position, 0.0, 1.0); }`;
const BACK_FRAGMENT = `
precision mediump float;
varying vec2 v_uv;
uniform vec3 u_inner, u_outer;
uniform float u_aspect;
void main() {
  float r = length(vec2(v_uv.x * u_aspect, v_uv.y)) / max(u_aspect, 1.0);
  gl_FragColor = vec4(mix(u_inner, u_outer, smoothstep(0.0, 1.2, r)), 1.0);
}`;

export const particles: PresetDefinition = {
  kind: "webgl",
  create(canvas) {
    const gl = glContext(canvas);
    if (!gl) return null;
    const points = program(gl, VERTEX, FRAGMENT);
    const back = program(gl, BACK_VERTEX, BACK_FRAGMENT);
    const u = uniforms(gl, points, ["u_time", "u_push", "u_pulse", "u_intensity", "u_size", "u_aspect", "u_swirl", "u_colors"] as const);
    const ub = uniforms(gl, back, ["u_inner", "u_outer", "u_aspect"] as const);
    const triangle = fullscreenTriangle(gl, back);
    const seeds = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: MAX_PARTICLES }, (_, i) => i), gl.STATIC_DRAW);
    const seedLocation = gl.getAttribLocation(points, "a_seed");
    const positionLocation = gl.getAttribLocation(back, "a_position");
    let swirl = 0;
    let push = 0;
    let scale = 1;

    return {
      resize(width, height) {
        gl.viewport(0, 0, width, height);
        // Point sizes in pixels follow the render scale so the field looks the same at any quality.
        scale = Math.max(0.5, Math.min(width, height) / 900);
      },
      render(f: Frame) {
        const aspect = f.width / f.height;
        const k = f.intensity;
        swirl += f.dt * (0.08 + 0.25 * k) * (f.reducedMotion ? 0.3 : 1);
        push += ((f.bands.bass * 0.8 + f.pulse * 0.4) * k - push) * 0.25;
        const colors = blendPalette(f.cover, f.palette, f.cover.length ? 0.25 : 0);
        const flat = Array.from({ length: COLORS }, (_, i) => vec3(mix(colors[i % colors.length], "#ffffff", 0.1))).flat();

        gl.disable(gl.BLEND);
        gl.useProgram(back);
        gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
        gl.enableVertexAttribArray(positionLocation);
        gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
        gl.uniform3fv(ub.u_inner, vec3(mix(f.palette.background, f.palette.primary, 0.12 + 0.1 * f.bands.bass * k)));
        gl.uniform3fv(ub.u_outer, vec3("#020106"));
        gl.uniform1f(ub.u_aspect, aspect);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disableVertexAttribArray(positionLocation);

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(points);
        gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
        gl.enableVertexAttribArray(seedLocation);
        gl.vertexAttribPointer(seedLocation, 1, gl.FLOAT, false, 0, 0);
        gl.uniform1f(u.u_time, f.t);
        gl.uniform1f(u.u_push, push);
        gl.uniform1f(u.u_pulse, f.pulse);
        gl.uniform1f(u.u_intensity, k);
        gl.uniform1f(u.u_size, 5 * scale);
        gl.uniform1f(u.u_aspect, aspect);
        gl.uniform1f(u.u_swirl, swirl);
        gl.uniform3fv(u.u_colors, flat);
        gl.drawArrays(gl.POINTS, 0, Math.round(MAX_PARTICLES * f.detail));
        gl.disableVertexAttribArray(seedLocation);
      },
      dispose() {
        gl.deleteBuffer(seeds);
        gl.deleteBuffer(triangle);
        gl.deleteProgram(points);
        gl.deleteProgram(back);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  },
};
