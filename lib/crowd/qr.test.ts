import { describe, expect, it } from "vitest";
import { qrMatrix, qrSvgPath } from "@/lib/crowd/qr";

describe("QR", () => {
  it("encodes a crowd link into a square matrix with finder patterns and a quiet zone", () => {
    const matrix = qrMatrix("https://mixinkey.vercel.app/crowd/AbCdEfGhIjKlMnOpQrStUvWx");
    const n = matrix.length;
    expect(matrix.every((row) => row.length === n)).toBe(true);
    // 60 characters at level M: version 4 (33 modules) + 2 × 2 border.
    expect(n).toBe(37);
    // Quiet zone light, then the top-left finder's dark 7-module edge.
    expect(matrix[0].every((m) => !m)).toBe(true);
    expect(matrix[2].slice(2, 9).every(Boolean)).toBe(true);
  });

  it("draws exactly the dark modules, run by run", () => {
    const matrix = [
      [false, true, true, false],
      [true, false, true, true],
    ];
    expect(qrSvgPath(matrix)).toBe("M1 0h2v1h-2zM0 1h1v1h-1zM2 1h2v1h-2z");
    const real = qrMatrix("hello");
    const area = [...qrSvgPath(real).matchAll(/h(\d+)v1/g)].reduce((sum, m) => sum + Number(m[1]), 0);
    expect(area).toBe(real.flat().filter(Boolean).length);
  });
});
