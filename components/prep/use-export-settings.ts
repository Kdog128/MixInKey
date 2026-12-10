"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { debouncedSave } from "@/lib/debounced-save";
import type { ExportSettings } from "@/lib/export/model";
import { DEFAULT_EXPORT_SETTINGS, exportSettingsSchema, readExportSettings } from "@/lib/export/settings";
import { visitorFetch } from "@/lib/visitor-id";

const STORAGE_KEY = "mixinkey-export-settings";
const SAVE_DELAY_MS = 600;

type Saved = "server" | "browser";

/** One per page, so a save started in the dialog outlives it and the next dialog reads the server after it lands. */
const serverSave = debouncedSave(async ({ settings, report }: { settings: ExportSettings; report: (saved: Saved) => void }) => {
  const res = await visitorFetch("/api/export-settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
    keepalive: true,
  }).catch(() => null);
  report(res?.ok ? "server" : "browser");
}, SAVE_DELAY_MS);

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
 * then the server's (`/api/export-settings`, stored with the taste profile,
 * read once any save from an earlier dialog has landed); edits are
 * validated, kept in the browser immediately and saved to the server shortly
 * after typing stops, or at once when the dialog closes. Without the
 * database the browser copy is all there is.
 */
export function useExportSettings(): ExportSettingsState {
  const [draft, setDraft] = useState<ExportSettings>(readLocal);
  const latest = useRef(draft);
  const [settings, setSettings] = useState<ExportSettings>(draft);
  const [saved, setSaved] = useState<ExportSettingsState["saved"]>("browser");
  const touched = useRef(false);

  const show = useCallback((value: ExportSettings) => {
    latest.current = value;
    setDraft(value);
    setSettings(value);
  }, []);

  useEffect(() => {
    serverSave
      .settled()
      .then(() => visitorFetch("/api/export-settings"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { settings: unknown; saved: boolean } | null) => {
        if (!data || touched.current) return;
        if (data.saved) {
          const server = readExportSettings(data.settings);
          show(server);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(server));
        }
        // Nothing on the server for this visitor yet: what shows is this browser's.
        setSaved(data.saved ? "server" : "browser");
      })
      .catch(() => undefined);
    // Closing the dialog sends a pending edit now instead of dropping it.
    return () => void serverSave.flush();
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
    setSaved("saving");
    serverSave.schedule({ settings: parsed.data, report: setSaved });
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
