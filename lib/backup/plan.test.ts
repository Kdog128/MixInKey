import { describe, expect, it } from "vitest";
import { BACKUP_APP, BACKUP_TABLES, BACKUP_VERSION, emptyBackupData, NOT_NULL, parseBackup, TABLE_SPECS, type Backup, type BackupRow, type BackupTable } from "@/lib/backup/format";
import { MOCK_TABLES } from "@/lib/mock/db/schema";
import { derivedId, mergeTaste, planRestore, uniqueKey, type ExistingRows } from "@/lib/backup/plan";
import { UNLEARNED } from "@/lib/dig/taste";

const ME = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-11T00:00:00.000Z");
const id = (prefix: string, n: number) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const GIG = id("a1", 1);
const GIG2 = id("a1", 2);
const SET = id("b1", 1);
const SESSION = id("c1", 1);

function backupWith(data: Partial<Record<BackupTable, BackupRow[]>>): Backup {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exported_at: "2026-12-09T21:30:00.000Z", data: { ...emptyBackupData(), ...data } };
}

const existing = (own: string[] = [], taken: string[] = [], keys: string[] = []): ExistingRows => ({ own: new Set(own), taken: new Set(taken), keys: new Set(keys) });

const sample = backupWith({
  gigs: [{ id: GIG, name: "Blue Light" }, { id: GIG2, name: "Loft" }],
  setlists: [{ id: SET, name: "Peak", gig_id: GIG }],
  setlist_tracks: [
    { setlist_id: SET, spotify_id: "sp-1", position: 1 },
    { setlist_id: SET, spotify_id: "sp-2", position: 2 },
  ],
  gig_pool_tracks: [
    { id: id("d1", 1), gig_id: GIG, title: "One", artist: "A", spotify_id: "sp-1" },
    { id: id("d1", 2), gig_id: GIG2, title: "Two", artist: "B", spotify_id: "sp-2" },
  ],
  perform_sessions: [{ id: SESSION, gig_id: GIG, setlist_id: SET }],
  perform_events: [{ id: id("e1", 1), session_id: SESSION, type: "track_started" }],
  guest_requests: [{ id: id("f1", 1), session_id: SESSION, gig_id: GIG, title: "Req", artist: "Guest" }],
  track_reactions: [{ id: id("71", 1), gig_id: GIG, reaction: "never", title: "One", artist: "A" }],
  favorites: [{ id: id("81", 1), spotify_id: "sp-1" }],
});

describe("derivedId", () => {
  it("is a stable uuid per visitor and id", () => {
    const a = derivedId(ME, GIG);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(derivedId(ME, GIG)).toBe(a);
    expect(derivedId("someone-else", GIG)).not.toBe(a);
    expect(derivedId(ME, GIG2)).not.toBe(a);
  });
});

describe("planRestore", () => {
  it("into an empty visitor keeps free ids and stamps the visitor on every row but set tracks", () => {
    const plan = planRestore({ backup: sample, clientId: ME, mode: "merge", existing: {}, taste: null });
    expect(plan.inserts.gigs.map((row) => [row.id, row.client_id])).toEqual([
      [GIG, ME],
      [GIG2, ME],
    ]);
    expect(plan.inserts.setlist_tracks).toEqual([
      { setlist_id: SET, spotify_id: "sp-1", position: 1 },
      { setlist_id: SET, spotify_id: "sp-2", position: 2 },
    ]);
    expect(plan.inserts.perform_events[0]).toMatchObject({ session_id: SESSION, client_id: ME });
    expect(Object.values(plan.counts).reduce((sum, c) => sum + c.added, 0)).toBe(12);
  });

  it("gives another visitor's ids new derived ids and follows them in every reference", () => {
    const taken = { gigs: existing([], [GIG]), setlists: existing([], [SET]), perform_sessions: existing([], [SESSION]) };
    const plan = planRestore({ backup: sample, clientId: ME, mode: "merge", existing: taken, taste: null });
    const gig = derivedId(ME, GIG);
    const set = derivedId(ME, SET);
    const session = derivedId(ME, SESSION);
    expect(plan.inserts.gigs.map((row) => row.id)).toEqual([gig, GIG2]);
    expect(plan.inserts.setlists[0]).toMatchObject({ id: set, gig_id: gig });
    expect(plan.inserts.setlist_tracks.every((row) => row.setlist_id === set)).toBe(true);
    expect(plan.inserts.gig_pool_tracks.map((row) => row.gig_id)).toEqual([gig, GIG2]);
    expect(plan.inserts.perform_sessions[0]).toMatchObject({ id: session, gig_id: gig, setlist_id: set });
    expect(plan.inserts.perform_events[0].session_id).toBe(session);
    expect(plan.inserts.guest_requests[0]).toMatchObject({ session_id: session, gig_id: gig });
    expect(plan.inserts.track_reactions[0].gig_id).toBe(gig);
    // Nothing the plan writes carries an id that belongs to someone else.
    const written = Object.values(plan.inserts).flat().map((row) => row.id);
    expect(written).not.toContain(GIG);
    expect(written).not.toContain(SET);
    expect(written).not.toContain(SESSION);
  });

  it("merge is idempotent: a second restore over the first one adds nothing", () => {
    const first = planRestore({ backup: sample, clientId: ME, mode: "merge", existing: { gigs: existing([], [GIG]) }, taste: null });
    const after = Object.fromEntries(
      (Object.keys(first.inserts) as BackupTable[]).map((table) => [table, existing(first.inserts[table].map((row) => row.id as string).filter(Boolean), [], table === "favorites" ? first.inserts.favorites.map((row) => uniqueKey(row, ["spotify_id"])!) : [])])
    ) as Record<BackupTable, ExistingRows>;
    // The second time, the derived gig id is the visitor's own; the original still belongs to someone else.
    after.gigs.taken.add(GIG);
    const second = planRestore({ backup: sample, clientId: ME, mode: "merge", existing: after, taste: null });
    expect(Object.values(second.inserts).flat()).toEqual([]);
    expect(second.counts.gigs).toEqual({ added: 0, skipped: 2 });
    expect(second.counts.setlist_tracks).toEqual({ added: 0, skipped: 2 });
  });

  it("merge keeps what you have: a gig you already have comes without its pool; hearted favorites stay", () => {
    const plan = planRestore({
      backup: sample,
      clientId: ME,
      mode: "merge",
      existing: { gigs: existing([GIG]), favorites: existing([], [], [uniqueKey({ spotify_id: "sp-1" }, ["spotify_id"])!]) },
      taste: null,
    });
    expect(plan.inserts.gigs.map((row) => row.id)).toEqual([GIG2]);
    expect(plan.inserts.gig_pool_tracks.map((row) => row.gig_id)).toEqual([GIG2]);
    // The set is new and may still point at the gig you have.
    expect(plan.inserts.setlists[0].gig_id).toBe(GIG);
    expect(plan.inserts.favorites).toEqual([]);
    expect(plan.counts.favorites).toEqual({ added: 0, skipped: 1 });
  });

  it("replace writes everything, never pointing at rows the visitor had (they are deleted first)", () => {
    const backup = backupWith({ setlists: [{ id: SET, name: "Peak", gig_id: GIG }], gig_pool_tracks: [{ id: id("d1", 1), gig_id: GIG, title: "One", artist: "A" }] });
    const plan = planRestore({ backup, clientId: ME, mode: "replace", existing: { gigs: existing([GIG]), setlists: existing([SET]) }, taste: null });
    expect(plan.inserts.setlists).toEqual([{ id: SET, name: "Peak", gig_id: null, client_id: ME }]);
    expect(plan.inserts.gig_pool_tracks).toEqual([]);
    expect(plan.counts.gig_pool_tracks).toEqual({ added: 0, skipped: 1 });
  });

  it("clears references to rows outside the file and drops rows that can't live without them", () => {
    const stranger = id("99", 9);
    const backup = backupWith({
      setlists: [{ id: SET, name: "Peak", gig_id: stranger }],
      perform_events: [{ id: id("e1", 1), session_id: stranger, type: "track_started" }],
      guest_requests: [{ id: id("f1", 1), session_id: stranger, gig_id: stranger, title: "Req", artist: "Guest" }],
    });
    const plan = planRestore({ backup, clientId: ME, mode: "merge", existing: { gigs: existing([], [stranger]) }, taste: null });
    expect(plan.inserts.setlists[0].gig_id).toBeNull();
    expect(plan.inserts.perform_events).toEqual([]);
    expect(plan.inserts.guest_requests).toEqual([]);
  });

  it("keeps the first of duplicate ids and duplicate pool tracks in a file", () => {
    const backup = backupWith({
      gigs: [{ id: GIG, name: "One" }, { id: GIG, name: "Again" }],
      gig_pool_tracks: [
        { id: id("d1", 1), gig_id: GIG, title: "One", artist: "A", spotify_id: "sp-1" },
        { id: id("d1", 2), gig_id: GIG, title: "One again", artist: "A", spotify_id: "sp-1" },
      ],
    });
    const plan = planRestore({ backup, clientId: ME, mode: "replace", existing: {}, taste: null });
    expect(plan.inserts.gigs.map((row) => row.name)).toEqual(["One"]);
    expect(plan.inserts.gig_pool_tracks.map((row) => row.title)).toEqual(["One"]);
  });

  it("leaves out tables the database can't take", () => {
    const plan = planRestore({ backup: sample, clientId: ME, mode: "merge", existing: {}, taste: null, skipTables: ["perform_sessions", "perform_events", "guest_requests"] });
    expect(plan.inserts.perform_sessions).toEqual([]);
    expect(plan.inserts.perform_events).toEqual([]);
    expect(plan.inserts.gigs).toHaveLength(2);
  });

  it("taste: replace takes the file's profile, merge only fills what's empty", () => {
    const incoming = { answers: { q1: "a", q2: "b" }, learned: { artists: { x: 2 }, styles: {}, notes: [] }, export_settings: { dj_name: "KYN" }, quiz_completed_at: "2026-01-01T00:00:00Z" };
    const mine = { answers: { q1: "b" }, learned: { artists: {}, styles: {}, notes: [] }, export_settings: { library: "/Music" }, quiz_completed_at: null };
    const backup = backupWith({ taste_profiles: [incoming] });
    expect(planRestore({ backup, clientId: ME, mode: "replace", existing: {}, taste: mine }).taste).toEqual(incoming);
    const merged = planRestore({ backup, clientId: ME, mode: "merge", existing: {}, taste: mine, now: NOW });
    expect(merged.taste).toEqual({
      answers: { q1: "b", q2: "b" },
      learned: { artists: { x: 2 }, styles: {}, notes: [] },
      // A file from before the recs migration: what the cap held back starts empty, and its reactions were learned under no reset.
      learned_overflow: { artists: {}, styles: {} },
      learned_reset_at: null,
      export_settings: { dj_name: "KYN", library: "/Music" },
      quiz_completed_at: "2026-01-01T00:00:00Z",
    });
    // Merging again changes nothing.
    expect(mergeTaste(merged.taste, incoming)).toEqual(merged.taste);
    expect(planRestore({ backup, clientId: ME, mode: "merge", existing: {}, taste: merged.taste }).counts.taste_profiles).toEqual({ added: 0, skipped: 1 });
  });
});

describe("planRestore: reactions and the learning they went into", () => {
  const reactions = [
    { id: id("72", 1), reaction: "ice", title: "Drop", artist: "Big Room Bro", track: { genres: ["big room"], taste_reset_at: null } },
    { id: id("72", 2), reaction: "fire", title: "Lift", artist: "Big Room Bro" },
    { id: id("72", 3), reaction: "never", title: "Cheese", artist: "Someone", track: { genres: [] } },
  ];
  const file = { answers: {}, learned: { artists: { "big room bro": -1 }, styles: {}, notes: ["🧊 Less like Big Room Bro — Drop"] }, learned_reset_at: null };
  const backup = backupWith({ track_reactions: reactions, taste_profiles: [file] });
  const under = (plan: ReturnType<typeof planRestore>) => plan.inserts.track_reactions.map((row) => (row.track as { taste_reset_at?: unknown } | undefined)?.taste_reset_at);

  it("keeps each 🔥/🧊's reset in a replace, and in a merge into an account with no reactions", () => {
    expect(under(planRestore({ backup, clientId: ME, mode: "replace", existing: {}, taste: null }))).toEqual([null, undefined, undefined]);
    const reset = { answers: {}, learned: { artists: {}, styles: {}, notes: [] }, learned_reset_at: "2026-12-09T00:00:00.000Z" };
    const fresh = planRestore({ backup, clientId: ME, mode: "merge", existing: {}, taste: reset, now: NOW });
    expect(under(fresh)).toEqual([null, undefined, undefined]);
    expect(fresh.taste).toMatchObject({ learned: file.learned, learned_reset_at: null });
  });

  it("a merge into an account with reactions moves the file's counted 🔥/🧊 to a fresh reset", () => {
    // The visitor's own 🧊 from before their reset was learned under null too, like the file's: it mustn't start counting.
    const reset = { answers: {}, learned: { artists: {}, styles: {}, notes: [] }, learned_reset_at: "2026-12-09T00:00:00.000Z" };
    const existing = { track_reactions: { own: new Set([id("75", 1)]), taken: new Set<string>(), keys: new Set<string>() } };
    const merged = planRestore({ backup, clientId: ME, mode: "merge", existing, taste: reset, now: NOW });
    expect(under(merged)).toEqual([NOW.toISOString(), NOW.toISOString(), undefined]);
    expect(merged.taste).toMatchObject({ learned: file.learned, learned_reset_at: NOW.toISOString() });
  });

  it("a merge takes back what the counted 🔥/🧊 the visitor already has taught (they don't count under the new generation)", () => {
    // Merged once into a profile with its own learning (the 🧊 came in UNLEARNED), reset, then merged again.
    const ice = { id: id("73", 1), reaction: "ice", title: "Drop", artist: "Big Room Bro", track: { genres: ["big room"] } };
    const learned = { artists: { "big room bro": -1 }, styles: { "big room": -1 }, notes: ["🧊 Less like Big Room Bro — Drop (big room)"] };
    const again = backupWith({ track_reactions: [ice], taste_profiles: [{ answers: {}, learned }] });
    const existing = { track_reactions: { own: new Set([ice.id]), taken: new Set<string>(), keys: new Set<string>() } };
    const reset = { answers: {}, learned: { artists: {}, styles: {}, notes: [] }, learned_reset_at: "2026-12-09T00:00:00.000Z" };
    const plan = planRestore({ backup: again, clientId: ME, mode: "merge", existing, taste: reset, now: NOW });
    expect(plan.inserts.track_reactions).toEqual([]);
    expect(plan.taste).toMatchObject({ learned: { artists: {}, styles: {}, notes: learned.notes }, learned_reset_at: NOW.toISOString() });
  });

  it("stamps a 🔥/🧊 as learned under no profile when the visitor keeps their own learning (or the file has none)", () => {
    const mine = { answers: {}, learned: { artists: { kept: 2 }, styles: {}, notes: ["🔥 More like Kept"] }, learned_reset_at: null };
    const kept = planRestore({ backup, clientId: ME, mode: "merge", existing: {}, taste: mine, now: NOW });
    expect(under(kept)).toEqual([UNLEARNED, UNLEARNED, undefined]);
    expect(kept.inserts.track_reactions[0].track).toEqual({ genres: ["big room"], taste_reset_at: UNLEARNED });
    expect(kept.taste).toMatchObject({ learned: mine.learned, learned_reset_at: null });
    const noTaste = backupWith({ track_reactions: reactions });
    expect(under(planRestore({ backup: noTaste, clientId: ME, mode: "replace", existing: {}, taste: null }))).toEqual([UNLEARNED, UNLEARNED, undefined]);
    expect(under(planRestore({ backup, clientId: ME, mode: "merge", existing: {}, taste: null, skipTables: ["taste_profiles"] }))).toEqual([UNLEARNED, UNLEARNED, undefined]);
  });
});

describe("planRestore: a counted 🔥/🧊 listed twice in the file", () => {
  const ice = (n: number) => ({ id: id("76", n), reaction: "ice", title: `Drop ${n}`, artist: "Big Room Bro", track: { genres: [] } });
  const learned = { artists: { "big room bro": -2 }, styles: {}, notes: [] };
  const reset = { answers: {}, learned: { artists: {}, styles: {}, notes: [] }, learned_reset_at: "2026-12-09T00:00:00.000Z" };
  const score = (plan: ReturnType<typeof planRestore>) => (plan.taste?.learned as { artists: Record<string, number> }).artists["big room bro"];

  it("is written once and still counts: its repeat isn't taken back out of the scores", () => {
    const backup = backupWith({ track_reactions: [ice(1), ice(1), ice(2)], taste_profiles: [{ answers: {}, learned }] });
    const theirs = { track_reactions: { own: new Set([id("75", 1)]), taken: new Set<string>(), keys: new Set<string>() } };
    const plan = planRestore({ backup, clientId: ME, mode: "merge", existing: theirs, taste: reset, now: NOW });
    expect(plan.inserts.track_reactions.map((r) => r.id)).toEqual([id("76", 1), id("76", 2)]);
    expect(score(plan)).toBe(-2);
  });

  it("is taken back once when the visitor already has it, however often the file lists it", () => {
    const backup = backupWith({ track_reactions: [ice(1), ice(1), ice(2)], taste_profiles: [{ answers: {}, learned }] });
    const theirs = { track_reactions: { own: new Set([id("76", 1)]), taken: new Set<string>(), keys: new Set<string>() } };
    const plan = planRestore({ backup, clientId: ME, mode: "merge", existing: theirs, taste: reset, now: NOW });
    expect(plan.inserts.track_reactions.map((r) => r.id)).toEqual([id("76", 2)]);
    expect(score(plan)).toBe(-1);
  });
});

describe("planRestore: a row restored before under a derived id", () => {
  it("lands on that copy again once the original's owner has deleted it, instead of a second copy", () => {
    const GIG = id("74", 1);
    const backup = backupWith({ gigs: [{ id: GIG, name: "Friday" }], gig_pool_tracks: [{ id: id("74", 2), gig_id: GIG, title: "One", artist: "A" }] });
    // The first restore found GIG taken (someone else's) and wrote it as derivedId; GIG is free now.
    const existing = { gigs: { own: new Set([derivedId(ME, GIG)]), taken: new Set<string>(), keys: new Set<string>() } };
    const merged = planRestore({ backup, clientId: ME, mode: "merge", existing, taste: null });
    expect(merged.inserts.gigs).toEqual([]);
    expect(merged.counts.gigs).toEqual({ added: 0, skipped: 1 });
    const replaced = planRestore({ backup, clientId: ME, mode: "replace", existing, taste: null });
    expect(replaced.inserts.gigs.map((g) => g.id)).toEqual([derivedId(ME, GIG)]);
    expect(replaced.inserts.gig_pool_tracks.map((p) => p.gig_id)).toEqual([derivedId(ME, GIG)]);
  });
});

describe("planRestore: venues", () => {
  const BLUE = id("e2", 1);
  const LOFT = id("e2", 2);
  const ATTIC = id("e2", 3);
  const MINE = id("e3", 1);
  const withVenues = backupWith({
    venues: [
      { id: BLUE, name: "The Blue Light", seed_key: "the-blue-light", residency: true },
      { id: LOFT, name: "Loft", seed_key: null },
      { id: ATTIC, name: "Attic", seed_key: null },
    ],
    gigs: [
      { id: GIG, name: "Thursday", venue_id: BLUE },
      { id: GIG2, name: "Loft night", venue_id: LOFT },
    ],
  });

  it("a merge onto a device that already has the residency points the file's gigs at the visitor's copy", () => {
    const venues = { ...existing([MINE], [], ['["the-blue-light"]']), keyIds: new Map([['["the-blue-light"]', MINE]]) };
    const plan = planRestore({ backup: withVenues, clientId: ME, mode: "merge", existing: { venues }, taste: null });
    expect(plan.inserts.venues.map((v) => v.name)).toEqual(["Loft", "Attic"]); // custom venues (no seed key) never collide
    expect(plan.counts.venues).toEqual({ added: 2, skipped: 1 });
    expect(plan.inserts.gigs.map((g) => [g.name, g.venue_id])).toEqual([
      ["Thursday", MINE],
      ["Loft night", LOFT],
    ]);
  });

  it("a replace brings the venues and every gig's link", () => {
    const plan = planRestore({ backup: withVenues, clientId: ME, mode: "replace", existing: {}, taste: null });
    expect(plan.inserts.venues).toHaveLength(3);
    expect(plan.inserts.gigs.map((g) => g.venue_id)).toEqual([BLUE, LOFT]);
  });

  it("without the venues table (or a file without venues), gigs come without venue_id", () => {
    const plan = planRestore({ backup: withVenues, clientId: ME, mode: "replace", existing: {}, taste: null, skipTables: ["venues"] });
    expect(plan.inserts.venues).toEqual([]);
    expect(plan.inserts.gigs.map((g) => "venue_id" in g)).toEqual([false, false]);
  });
});

describe("mergeTaste", () => {
  it("keeps the visitor's learned signals when only their listening (Spotify / Last.fm) is filled", () => {
    const mine = { answers: {}, learned: { artists: {}, styles: {}, notes: [], sets: null, listening: { spotify: { artists: ["Kayla Strand"], genres: ["house"] } } } };
    const file = { answers: {}, learned: { artists: { "dex carrow": 2 }, styles: {}, notes: [], sets: null, listening: {} } };
    expect(mergeTaste(mine, file).learned).toEqual(mine.learned);
    expect(mergeTaste({ answers: {}, learned: { artists: {}, styles: {}, notes: [], sets: null, listening: {} } }, file).learned).toEqual(file.learned);
  });

  it("takes what the cap holds back and the reset generation along with the learned signals, or neither", () => {
    const learning = { learned_overflow: { artists: { "dex carrow": 3 }, styles: {} }, learned_reset_at: "2026-12-01T00:00:00Z" };
    const file = { answers: {}, learned: { artists: { "dex carrow": 5 }, styles: {}, notes: [], sets: null, listening: {} }, ...learning };
    const empty = { artists: {}, styles: {}, notes: [], sets: null, listening: {} };
    expect(mergeTaste({ answers: {}, learned: empty, learned_reset_at: "2026-12-09T00:00:00Z" }, file)).toMatchObject({ learned: file.learned, ...learning });
    const mine = { answers: {}, learned: { ...empty, artists: { kept: 1 } }, learned_overflow: { artists: {}, styles: {} }, learned_reset_at: null };
    expect(mergeTaste(mine, file)).toMatchObject({ learned: mine.learned, learned_overflow: mine.learned_overflow, learned_reset_at: null });
  });
});

describe("parseBackup", () => {
  it("accepts a backup, drops unknown keys and client ids", () => {
    const result = parseBackup({ ...sample, data: { ...sample.data, gigs: [{ id: GIG, name: "Blue Light", client_id: "someone", extra: 1 }] } });
    expect(result.ok && result.backup.data.gigs).toEqual([{ id: GIG, name: "Blue Light" }]);
  });

  it("accepts a saved set track with no Spotify match (spotify_id \"\"), as the setlist routes store it", () => {
    const tracks = [{ setlist_id: SET, spotify_id: "", position: 1 }];
    const result = parseBackup({ ...sample, data: { ...sample.data, setlist_tracks: tracks } });
    expect(result.ok && result.backup.data.setlist_tracks).toEqual(tracks);
  });

  it("explains what's wrong", () => {
    expect(parseBackup("nope")).toEqual({ ok: false, error: "This file isn't a MixInKey backup." });
    expect(parseBackup({ app: "krate", version: 1 })).toEqual({ ok: false, error: "This file isn't a MixInKey backup." });
    expect(parseBackup({ ...sample, version: 2 })).toMatchObject({ ok: false, error: expect.stringContaining("newer MixInKey") });
    expect(parseBackup({ ...sample, data: { gigs: [{ id: "not-a-uuid", name: "x" }] } })).toMatchObject({ ok: false, error: expect.stringContaining("data.gigs.0.id") });
    expect(parseBackup({ ...sample, data: { track_reactions: [{ id: GIG, reaction: "love", title: "a", artist: "b" }] } })).toMatchObject({ ok: false });
    expect(parseBackup({ ...sample, data: { taste_profiles: [{}, {}] } })).toMatchObject({ ok: false, error: expect.stringContaining("more than one profile") });
  });

  it("refuses null in a NOT NULL column before anything is replaced (a gig's brief, a pool track's title)", () => {
    expect(parseBackup({ ...sample, data: { ...sample.data, gigs: [{ id: GIG, name: "Blue Light", brief: null }] } })).toMatchObject({
      ok: false,
      error: expect.stringContaining("data.gigs.0.brief"),
    });
    expect(parseBackup({ ...sample, data: { ...sample.data, gigs: [{ id: GIG, name: "Blue Light" }] } })).toMatchObject({ ok: true }); // left out: the default applies
  });

  it("refuses a value the database would refuse, so a restore never writes part of a file (a BPM of 500, a 13A key, text in a number column)", () => {
    const withRow = (table: BackupTable, row: BackupRow) => parseBackup({ ...sample, data: { ...sample.data, [table]: [{ ...sample.data[table][0], ...row }] } });
    const refused = (table: BackupTable, row: BackupRow, column: string) =>
      expect(withRow(table, row), `${table}.${column}`).toMatchObject({ ok: false, error: expect.stringContaining(`data.${table}.0.${column}`) });
    refused("gig_pool_tracks", { bpm: 500 }, "bpm");
    refused("gig_bench_tracks", { gig_id: GIG, title: "x", artist: "y", id: id("d2", 1), camelot: "13A" }, "camelot");
    refused("gig_pool_tracks", { position: "first" }, "position");
    refused("gig_pool_tracks", { genres: "house" }, "genres");
    refused("gigs", { gig_date: "next friday" }, "gig_date");
    refused("gigs", { pool_ordered: "yes" }, "pool_ordered");
    refused("perform_events", { deck: 7 }, "deck");
    refused("perform_events", { at: "soon" }, "at");
    refused("setlist_tracks", { position: 1.5 }, "position");
    // jsonb columns keep the shape the app reads: a plan is a list of track snapshots, a payload an object.
    refused("perform_sessions", { plan: {} }, "plan");
    refused("perform_sessions", { plan: ["sp-1"] }, "plan");
    refused("perform_events", { payload: [] }, "payload");
    refused("gig_pool_tracks", { sources: {} }, "sources");
    refused("taste_profiles", { learned: "lots" }, "learned");
    // What exports look like (PostgREST and mock mode) passes.
    expect(
      withRow("gig_pool_tracks", { bpm: 124.5, camelot: "8A", confidence: "high", energy: 0.7, genres: ["house"], year: 2024, created_at: "2026-12-09T10:00:00.123456+00:00" })
    ).toMatchObject({ ok: true });
    expect(withRow("gigs", { gig_date: "2026-12-12", start_time: "22:00", end_time: "03:00:00", reviewed_at: "2026-12-13T09:00:00.000Z" })).toMatchObject({ ok: true });
    expect(withRow("perform_events", { deck: 2, confidence: 0.9, at: "2026-12-12T23:10:00+00:00", payload: { request_id: "r" } })).toMatchObject({ ok: true });
    expect(withRow("perform_sessions", { plan: [{ spotify_id: "sp-1", name: "One" }], settings: {} })).toMatchObject({ ok: true });
    expect(withRow("perform_events", { track: null })).toMatchObject({ ok: true });
  });

  it("knows every NOT NULL column the migrations declare for the backed-up columns", () => {
    for (const table of BACKUP_TABLES) {
      const notNull = (MOCK_TABLES[table] as { notNull?: readonly string[] }).notNull ?? [];
      expect([...NOT_NULL[table]].sort(), table).toEqual(TABLE_SPECS[table].columns.filter((column) => notNull.includes(column)).sort());
    }
  });

  it("reads a table absent from the file (an older export) as missing, so a restore leaves it alone", () => {
    const { venues: _venues, ...older } = sample.data;
    const result = parseBackup({ ...sample, data: older });
    expect(result.ok && result.backup.missing).toEqual(["venues"]);
    expect(result.ok && result.backup.data.venues).toEqual([]);
    const listed = parseBackup({ ...sample, missing: ["guest_requests"] });
    expect(listed.ok && listed.backup.missing).toEqual(["guest_requests"]);
    const whole = parseBackup(sample);
    expect(whole.ok && whole.backup.missing).toBeUndefined();
  });

  it("caps the rows per table", () => {
    const many = Array.from({ length: 50_001 }, (_, n) => ({ track1_spotify_id: "a", track2_spotify_id: "b", id: id("aa", n) }));
    expect(parseBackup({ ...sample, data: { comparison_history: many } })).toMatchObject({ ok: false, error: expect.stringContaining("comparison_history") });
  });
});
