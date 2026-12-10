/**
 * QR codes for crowd links and (5c) the guest request page, as one SVG path:
 * `uqr` (MIT, no dependencies, ~8 KB — Reed–Solomon, masking and version
 * choice are worth a vetted encoder) builds the module matrix; `qrSvgPath`
 * turns each row's runs of dark modules into rectangles. Pure.
 *
 * Used by `components/crowd/qr-code.tsx`. Key exports: `qrMatrix`, `qrSvgPath`.
 */
import { encode } from "uqr";

/** The module matrix (true = dark) with a 2-module quiet zone, error correction M (15%: a scuffed or glared screen still scans). */
export function qrMatrix(text: string): boolean[][] {
  return encode(text, { ecc: "M", border: 2 }).data;
}

/** `M x y h w v 1 h -w z` per run of dark modules, row by row. */
export function qrSvgPath(matrix: readonly (readonly boolean[])[]): string {
  let d = "";
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const from = x;
      while (x + 1 < row.length && row[x + 1]) x++;
      d += `M${from} ${y}h${x - from + 1}v1h${-(x - from + 1)}z`;
    }
  });
  return d;
}
