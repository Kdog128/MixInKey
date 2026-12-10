"use client";

import { useMemo } from "react";
import { qrMatrix, qrSvgPath } from "@/lib/crowd/qr";
import { cn } from "@/lib/utils";

/** A QR code for `value`, dark on white (what every phone camera reads best), crisp at any size. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const matrix = qrMatrix(value);
    return { size: matrix.length, path: qrSvgPath(matrix) };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={cn("rounded-lg bg-white", className)} data-qr={value}>
      <path d={path} fill="#09090b" />
    </svg>
  );
}
