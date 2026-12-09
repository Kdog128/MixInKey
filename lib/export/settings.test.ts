import { describe, expect, it } from "vitest";
import { SETTINGS } from "@/lib/export/export.fixture";
import { DEFAULT_EXPORT_SETTINGS, exportSettingsSchema, readExportSettings } from "@/lib/export/settings";

describe("export settings", () => {
  it("has neutral defaults that pass the schema", () => {
    expect(exportSettingsSchema.parse(DEFAULT_EXPORT_SETTINGS)).toEqual(DEFAULT_EXPORT_SETTINGS);
    expect(DEFAULT_EXPORT_SETTINGS).toEqual({ libraryPath: "/Users/you/Music", filenamePattern: "{artist} - {title} ({mix}).mp3", djName: "" });
  });

  it.each(["/Users/dj/Music", "/", "C:\\Users\\dj\\Music", "C:/Music/", "D:"])("accepts the folder %s", (libraryPath) => {
    expect(exportSettingsSchema.safeParse({ ...SETTINGS, libraryPath }).success).toBe(true);
  });

  it.each([
    ["libraryPath", "Music"],
    ["libraryPath", "~/Music"],
    ["libraryPath", "  "],
    ["libraryPath", `/${"x".repeat(500)}`],
    ["filenamePattern", "{artist}.mp3"],
    ["filenamePattern", ""],
    ["djName", "x".repeat(81)],
    ["djName", 7],
  ])("rejects %s = %j", (key, value) => {
    expect(exportSettingsSchema.safeParse({ ...SETTINGS, [key]: value }).success).toBe(false);
  });

  it("explains a bad folder or pattern", () => {
    const result = exportSettingsSchema.safeParse({ ...SETTINGS, libraryPath: "~/Music", filenamePattern: "{artist}" });
    expect(result.error?.issues.map((i) => i.message)).toEqual([
      "Use the full folder path, like /Users/you/Music or C:\\Users\\you\\Music",
      "The pattern needs {title}",
    ]);
  });

  it("reads stored settings, replacing each bad field with its default", () => {
    expect(readExportSettings(null)).toEqual(DEFAULT_EXPORT_SETTINGS);
    expect(readExportSettings("nope")).toEqual(DEFAULT_EXPORT_SETTINGS);
    expect(readExportSettings({ libraryPath: " C:\\DJ ", filenamePattern: "{artist}", djName: " DJ KYN ", extra: 1 })).toEqual({
      libraryPath: "C:\\DJ",
      filenamePattern: DEFAULT_EXPORT_SETTINGS.filenamePattern,
      djName: "DJ KYN",
    });
    expect(readExportSettings(SETTINGS)).toEqual(SETTINGS);
  });
});
