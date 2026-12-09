/**
 * Bass tunnel (WebGL): rings rushing toward the crowd down a tunnel in the
 * set's colours; the bass sets the speed and how bright the rings burn, the
 * beat swells them, the highs light thin spokes. Every pixel is computed
 * (a depth field per pixel), which a fragment shader does in parallel —
 * why this one is WebGL; its cost scales with the render resolution, which
 * the governor lowers when frames slip.
 */
import { fullscreenTriangle, glContext, program, uniforms, vec3 } from "@/components/visualizer/presets/gl";
import type { Frame, PresetDefinition } from "@/lib/visualizer/engine";
import { mix } from "@/lib/visualizer/palette";

const VERTEX = `attribute vec2 a_position; void main() { gl_Position = vec4(a_position, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 u_res;
uniform float u_time, u_travel, u_bass, u_pulse, u_high, u_intensity;
uniform vec3 u_c1, u_c2, u_bg;
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);
  float r = length(p);
  float a = atan(p.y, p.x);
  float z = 0.32 / max(r, 0.015) + u_travel;
  float rings = pow(0.5 + 0.5 * cos(z * 6.2831853), 7.0 - 3.5 * u_bass);
  float spokes = pow(0.5 + 0.5 * cos(a * 10.0 + z * 0.6 + u_time * 0.15), 18.0) * u_high;
  float depth = smoothstep(0.02, 0.55, r);
  vec3 col = mix(u_c1, u_c2, 0.5 + 0.5 * sin(z * 0.45));
  float glow = rings * (0.3 + 0.7 * u_intensity) * (0.55 + 0.45 * u_pulse * u_intensity) + 0.35 * spokes * u_intensity;
  vec3 c = u_bg + col * glow * depth;
  c *= smoothstep(1.35, 0.25, r);
  gl_FragColor = vec4(c, 1.0);
}`;

export const tunnel: PresetDefinition = {
  kind: "webgl",
  create(canvas) {
    const gl = glContext(canvas);
    if (!gl) return null;
    const p = program(gl, VERTEX, FRAGMENT);
    const u = uniforms(gl, p, ["u_res", "u_time", "u_travel", "u_bass", "u_pulse", "u_high", "u_intensity", "u_c1", "u_c2", "u_bg"] as const);
    const triangle = fullscreenTriangle(gl, p);
    let travel = 0;
    let size = [canvas.width, canvas.height];
    return {
      resize(width, height) {
        size = [width, height];
        gl.viewport(0, 0, width, height);
      },
      render(f: Frame) {
        const k = f.intensity;
        travel += f.dt * (0.25 + 1.4 * f.bands.bass * k + 0.25 * f.pulse * k) * (f.reducedMotion ? 0.35 : 1);
        gl.useProgram(p);
        gl.bindBuffer(gl.ARRAY_BUFFER, triangle);
        gl.uniform2f(u.u_res, size[0], size[1]);
        gl.uniform1f(u.u_time, f.t);
        gl.uniform1f(u.u_travel, travel);
        gl.uniform1f(u.u_bass, f.bands.bass);
        gl.uniform1f(u.u_pulse, f.pulse);
        gl.uniform1f(u.u_high, f.bands.high);
        gl.uniform1f(u.u_intensity, k);
        gl.uniform3fv(u.u_c1, vec3(f.palette.primary));
        gl.uniform3fv(u.u_c2, vec3(f.palette.secondary));
        gl.uniform3fv(u.u_bg, vec3(mix(f.palette.background, "#000000", 0.4)));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose() {
        gl.deleteBuffer(triangle);
        gl.deleteProgram(p);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  },
};
