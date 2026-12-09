/**
 * The DJ's export settings (Krate's Rekordbox settings, `qa/KRATE_SPEC.md`
 * §9): the library folder, the filename pattern and the DJ name, with their
 * Zod schema and neutral defaults (nobody's home folder). Pure; client and
 * server.
 *
 * - `libraryPath`: an absolute folder, POSIX ("/Users/you/Music") or Windows
 *   ("C:\Users\you\Music", "C:/…"); `~` isn't expanded, so it's refused.
 * - `filenamePattern`: needs `{title}`, so tracks don't all get one name.
 * - `djName`: may be empty.
 *
 * Used by the export dialog (validates and stores them) and `exportList`.
 * Key exports: `exportSettingsSchema`, `DEFAULT_EXPORT_SETTINGS`,
 * `readExportSettings`.
 */
import { z } from "zod";
import type { ExportSettings } from "@/lib/export/model";

export const exportSettingsSchema = z.object({
  libraryPath: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .regex(/^(\/|[A-Za-z]:([\\/]|$))/, "Use the full folder path, like /Users/you/Music or C:\\Users\\you\\Music"),
  filenamePattern: z.string().trim().min(1).max(200).includes("{title}", "The pattern needs {title}"),
  djName: z.string().trim().max(80),
}) satisfies z.ZodType<ExportSettings>;

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  libraryPath: "/Users/you/Music",
  filenamePattern: "{artist} - {title} ({mix}).mp3",
  djName: "",
};

/** Stored settings, each invalid or missing field replaced by its default. */
export function readExportSettings(value: unknown): ExportSettings {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const field = (key: keyof ExportSettings) => {
    const parsed = exportSettingsSchema.shape[key].safeParse(raw[key]);
    return parsed.success ? parsed.data : DEFAULT_EXPORT_SETTINGS[key];
  };
  return { libraryPath: field("libraryPath"), filenamePattern: field("filenamePattern"), djName: field("djName") };
}
