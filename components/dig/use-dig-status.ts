"use client";

import { useEffect, useState } from "react";
import { fetchDigStatus, type DigStatus } from "@/lib/dig/client";

/** `GET /api/dig/status` once on mount (null until it answers; the route never errors). */
export function useDigStatus(): DigStatus | null {
  const [status, setStatus] = useState<DigStatus | null>(null);
  useEffect(() => {
    let live = true;
    fetchDigStatus()
      .then((next) => live && setStatus(next))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return status;
}
