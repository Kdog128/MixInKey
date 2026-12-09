import { describe, expect, it } from "vitest";
import type { PerformEvent } from "@/lib/midi/sync";
import { appendEventsSchema, controllerLogEvent, createSessionSchema, PERFORM_EVENT_TYPES, snapshotTrack } from "@/lib/perform/model";

const controller = (type: PerformEvent["type"], extra: Partial<PerformEvent> = {}): PerformEvent => ({
  type,
  at: 1_700_000_000_000,
  deck: 2,
  position: 1,
  from: 0,
  source: "controller",
  confidence: 0.8,
  ...extra,
});

const snap = snapshotTrack({ spotify_id: "sp1", name: "Bongo Fever", artist: "Kofi", image: null, bpm: 124, camelot_label: "8A", duration_ms: 0 });

describe("controllerLogEvent", () => {
  const options = { id: "e1", track: (p: number) => (p === 1 ? snap : null) };

  it("logs deck events as they come, renaming Phase 10's track_started to deck_started", () => {
    expect(controllerLogEvent(controller("track_started"), options)).toEqual({
      id: "e1",
      type: "deck_started",
      at: 1_700_000_000_000,
      position: 1,
      from_position: 0,
      deck: 2,
      source: "controller",
      confidence: 0.8,
      spotify_id: "sp1",
      track: snap,
      payload: {},
    });
    for (const type of ["track_loaded", "transition_started", "transition_ended", "track_stopped"] as const) {
      expect(controllerLogEvent(controller(type), options)?.type).toBe(type);
    }
  });

  it("leaves now-playing changes and manual events to the set state", () => {
    expect(controllerLogEvent(controller("now_playing_changed"), options)).toBeNull();
    expect(controllerLogEvent(controller("track_loaded", { source: "manual" }), options)).toBeNull();
    expect(controllerLogEvent(controller("track_loaded", { position: null }), options)).toMatchObject({ track: null, spotify_id: null });
  });

  it("snapshots a track without a known length as null", () => {
    expect(snap.duration_ms).toBeNull();
  });
});

describe("schemas", () => {
  const id = "a5000000-0000-4000-8000-000000000001";

  it("accepts every event type and fills defaults", () => {
    const events = PERFORM_EVENT_TYPES.map((type, i) => ({ id: `${id.slice(0, -2)}${String(i).padStart(2, "0")}`, type, at: "2026-12-09T21:30:00.000Z" }));
    const parsed = appendEventsSchema.parse({ events });
    expect(parsed.events[0]).toMatchObject({ source: "manual", position: null, deck: null, payload: {}, track: null });
  });

  it("refuses unknown types, bad ids, oversized payloads and empty batches", () => {
    const ok = { id, type: "track_started", at: "2026-12-09T21:30:00Z" };
    expect(appendEventsSchema.safeParse({ events: [{ ...ok, type: "drop_table" }] }).success).toBe(false);
    expect(appendEventsSchema.safeParse({ events: [{ ...ok, id: "nope" }] }).success).toBe(false);
    expect(appendEventsSchema.safeParse({ events: [{ ...ok, payload: { big: "x".repeat(5000) } }] }).success).toBe(false);
    expect(appendEventsSchema.safeParse({ events: [] }).success).toBe(false);
    expect(appendEventsSchema.safeParse({ events: [ok], extra: 1 }).success).toBe(false);
  });

  it("a session needs an id and a start time; gig and set are optional", () => {
    expect(createSessionSchema.parse({ id, started_at: "2026-12-09T21:30:00Z" })).toMatchObject({ gig_id: null, setlist_id: null, mode: "perform", plan: [] });
    expect(createSessionSchema.safeParse({ id }).success).toBe(false);
  });
});
