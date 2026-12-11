/**
 * Every file in supabase/migrations/ has a unique 14-digit version, so the
 * apply order is unambiguous and the Supabase CLI never sees two files as one
 * migration (docs/MIGRATIONS.md). Two branches picking the same version is the
 * usual way this breaks: the one merged second renames its file.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = readdirSync(join(__dirname, "../../supabase/migrations")).filter((name) => name.endsWith(".sql"));

describe("supabase/migrations", () => {
  it("names every file <14-digit version>_<name>.sql", () => {
    for (const file of files) expect(file, file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
  });

  it("uses each version once", () => {
    const byVersion = new Map<string, string[]>();
    for (const file of files) byVersion.set(file.slice(0, 14), [...(byVersion.get(file.slice(0, 14)) ?? []), file]);
    const duplicates = [...byVersion.values()].filter((names) => names.length > 1);
    expect(duplicates).toEqual([]);
  });
});
