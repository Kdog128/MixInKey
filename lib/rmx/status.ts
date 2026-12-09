"use client";

import { useCallback, useState } from "react";

/**
 * Prep status of RMX moments, per browser (localStorage), keyed by moment id.
 * Moves to a table once sets belong to gigs (Phase 1 of the 0–9 track).
 */
export type MomentStatus = "done" | "dismissed";

const STORAGE_KEY = "mixinkey-rmx-status";

function read(): Record<string, MomentStatus> {
  if (typeof window === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function useMomentStatus() {
  const [status, setStatus] = useState<Record<string, MomentStatus>>(read);
  const set = useCallback((id: string, value: MomentStatus | null) => {
    setStatus((prev) => {
      const next = { ...prev };
      if (value) next[id] = value;
      else delete next[id];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [status, set] as const;
}
