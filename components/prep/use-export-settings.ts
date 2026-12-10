"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ExportSettings } from "@/lib/export/model";
import { DEFAULT_EXPORT_SETTINGS, exportSettingsSchema, readExportSettings } from "@/lib/export/settings";
import { visitorFetch } from "@/lib/visitor-id";

const STORAGE_KEY = "mixinkey-export-settings";
const SAVE_DELAY_MS = 600;

function readLocal(): ExportSettings {
  if (typeof window === "undefined") return DEFAULT_EXPORT_SETTINGS;
  try {
    return readExportSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_EXPORT_SETTINGS;
  }
}

export interface ExportSettingsState {
  /** What the fields show (may be invalid while typing). */
  draft: ExportSettings;
  /** The draft when it's valid, else the last valid settings: what exports use. */
  settings: ExportSettings;
  /** Per field, the first problem with the draft. */
  errors: Partial<Record<keyof ExportSettings, string>>;
  /** Still the neutral defaults (the DJ hasn't set their folder). */
  isDefault: boolean;
  /** Saved for this visitor (server) or only in this browser (no database yet). */
  saved: "server" | "browser" | "saving";
  update: (patch: Partial<ExportSettings>) => void;
}

/**
 * The visitor's export settings (use it in client-only UI, e.g. a dialog's
 * content: the first render reads localStorage): shown from this browser's copy at once,
 * then the server's (`/api/export-settings`, stored with the taste profile);
 * edits are validated, kept in the browser immediately and saved to the
 * server shortly after typing stops. Without the database the browser copy
 * is all there is.
 */
export function useExportSettings(): ExportSettingsState {
  const [draft, setDraft] = useState<ExportSettings>(readLocal);
  const latest = useRef(draft);
  const [settings, setSettings] = useState<ExportSettings>(draft);
  const [saved, setSaved] = useState<ExportSettingsState["saved"]>("browser");
  const timer = useRef<number | undefined>(undefined);
  const touched = useRef(false);

  const show = useCallback((value: ExportSettings) => {
    latest.current = value;
    setDraft(value);
    setSettings(value);
  }, []);

  useEffect(() => {
    visitorFetch("/api/export-settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { settings: unknown; saved: boolean } | null) => {
        if (!data || touched.current) return;
        if (data.saved) {
          const server = readExportSettings(data.settings);
          show(server);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(server));
        }
        setSaved("server");
      })
      .catch(() => undefined);
    return () => window.clearTimeout(timer.current);
  }, [show]);

  const update = useCallback((patch: Partial<ExportSettings>) => {
    touched.current = true;
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    const parsed = exportSettingsSchema.safeParse(next);
    if (!parsed.success) return;
    setSettings(parsed.data);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.data));
    window.clearTimeout(timer.current);
    setSaved("saving");
    timer.current = window.setTimeout(() => {
      visitorFetch("/api/export-settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) })
        .then((res) => setSaved(res.ok ? "server" : "browser"))
        .catch(() => setSaved("browser"));
    }, SAVE_DELAY_MS);
  }, []);

  const parsed = exportSettingsSchema.safeParse(draft);
  const errors: ExportSettingsState["errors"] = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof ExportSettings;
      errors[key] ??= issue.message;
    }
  }
  const isDefault = settings.libraryPath === DEFAULT_EXPORT_SETTINGS.libraryPath;
  return { draft, settings, errors, isDefault, saved, update };
}
