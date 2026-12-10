import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { partyQueue } from "@/lib/requests/store";

const A = "11111111-1111-4111-8111-111111111111";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 9, 12, 0) + minute * 60_000).toISOString();

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetMockDb();
});

describe("partyQueue", () => {
  it("shows a new suggestion after a gig has had hundreds, and the 20 decided most recently", async () => {
    const db = createMockSupabaseClient();
    const { data } = await db.from("gigs").insert({ client_id: A, name: "Rooftop" }).select("id").single();
    const gigId = (data as { id: string }).id;
    const suggestion = (n: number, status: string, decided: string | null) => ({
      client_id: A,
      gig_id: gigId,
      kind: "collab",
      status,
      spotify_id: `sp${n}`,
      title: `Track ${n}`,
      artist: "Two Step Theory",
      track: {},
      created_at: at(n),
      decided_at: decided,
    });
    // 320 suggestions the DJ already went through, then one guests just sent.
    await db.from("guest_requests").insert(Array.from({ length: 320 }, (_, n) => suggestion(n, n % 2 ? "accepted" : "dismissed", at(1000 + n))));
    await db.from("guest_requests").insert(suggestion(500, "pending", null));

    const { suggestions } = await partyQueue(db, A, gigId);
    expect(suggestions[0]).toMatchObject({ status: "pending", track: { spotify_id: "sp500" } });
    expect(suggestions.slice(1).map((s) => s.track.spotify_id)).toEqual(Array.from({ length: 20 }, (_, i) => `sp${319 - i}`));
  });
});
