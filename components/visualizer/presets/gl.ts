/**
 * Small WebGL helpers for the WebGL presets: a context (WebGL 2, else 1 —
 * the shaders are GLSL ES 1.00 so both run them), a linked program, a
 * full-screen triangle, and hex colours as vec3s.
 */
import { hexToRgb } from "@/lib/visualizer/palette";

export type GL = WebGLRenderingContext | WebGL2RenderingContext;

export function glContext(canvas: HTMLCanvasElement): GL | null {
  const options: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: "high-performance" };
  return (canvas.getContext("webgl2", options) as WebGL2RenderingContext | null) ?? (canvas.getContext("webgl", options) as WebGLRenderingContext | null);
}

function shader(gl: GL, type: number, source: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export function program(gl: GL, vertex: string, fragment: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

/** Uniform locations by name, looked up once. */
export function uniforms<K extends string>(gl: GL, p: WebGLProgram, names: readonly K[]): Record<K, WebGLUniformLocation | null> {
  return Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])) as Record<K, WebGLUniformLocation | null>;
}

/** One triangle that covers the viewport, bound to `attribute` (vec2). */
export function fullscreenTriangle(gl: GL, p: WebGLProgram, attribute = "a_position"): WebGLBuffer {
  const buffer = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const location = gl.getAttribLocation(p, attribute);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  return buffer;
}

export const vec3 = (hex: string): [number, number, number] => hexToRgb(hex).map((c) => c / 255) as [number, number, number];
