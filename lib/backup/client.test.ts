import { describe, expect, it } from "vitest";
import { backupLinkUrl, restoreSummary, tokenFromLink } from "@/lib/backup/client";
import { BACKUP_TABLES, type BackupTable } from "@/lib/backup/format";
import type { TableCounts } from "@/lib/backup/plan";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv_-12";

const tables = (counts: Partial<Record<BackupTable, Partial<TableCounts>>>) =>
  Object.fromEntries(BACKUP_TABLES.map((table) => [table, { added: 0, skipped: 0, ...counts[table] }])) as Record<BackupTable, TableCounts>;

describe("tokenFromLink", () => {
  it("reads a link or a bare token", () => {
    expect(tokenFromLink(backupLinkUrl("https://mixinkey.vercel.app", TOKEN))).toBe(TOKEN);
    expect(tokenFromLink(`  ${TOKEN}\n`)).toBe(TOKEN);
    expect(tokenFromLink(`http://localhost:3000/api/backup/pull/${TOKEN}?x=1`)).toBe(TOKEN);
  });

  it("turns down anything else", () => {
    expect(tokenFromLink("")).toBeNull();
    expect(tokenFromLink("https://mixinkey.vercel.app/gigs")).toBeNull();
    expect(tokenFromLink("short")).toBeNull();
  });
});

describe("restoreSummary", () => {
  it("lists what was added, singular and plural, and what was already there", () => {
    expect(restoreSummary({ tables: tables({ gigs: { added: 1 }, gig_pool_tracks: { added: 50 }, setlists: { added: 2, skipped: 1 }, favorites: { skipped: 2 } }) })).toBe(
      "Added 1 gig, 2 sets and 50 pool tracks. 3 were already here."
    );
    expect(restoreSummary({ tables: tables({ taste_profiles: { added: 1 } }) })).toBe("Added 1 taste profile.");
    expect(restoreSummary({ tables: tables({ gigs: { skipped: 1 } }) })).toBe("Nothing new to add. 1 was already here.");
  });
});
