import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Match, MatchEvent, Player } from "./domain/types";

// Without Supabase settings the store keeps everything in localStorage, so a stand-in for
// that is all these need.
const KEY = "fairsides:v1";
const box = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => box.get(k) ?? null,
  setItem: (k: string, v: string) => void box.set(k, v),
});
const { actions } = await import("./store");

const player = (id: string, name: string): Player => ({
  id,
  name,
  stats: { pace: 60, stamina: 60, shooting: 60, passing: 60, dribbling: 60, defending: 60 },
  gk: 40,
  primaryPos: "MID",
  secondaryPos: null,
  foot: "right",
  canGk: false,
  playstyle: "balanced",
});
const goal = (id: string, side: "a" | "b", playerId: string | null): MatchEvent => ({ id, at: 1, minute: 1, kind: "goal", side, playerId });

const PLAYERS = [player("host", "Hana"), player("sam", "Sam"), player("lee", "Sam Lee"), player("dev", "Dev"), player("wait", "Wen"), player("ref", "Reza")];

function setup(over: Partial<Match> = {}, userId = "host") {
  const match: Match = {
    id: "m",
    hostId: "host",
    title: "T",
    venue: "V",
    datetime: "2030-01-01T20:00",
    perSide: 3,
    maxPlayers: 4,
    minPlayers: 6,
    fee: 0,
    visibility: "public",
    inviteCode: "X",
    status: "open",
    participants: ["host", "sam", "lee", "dev", "wait"].map((id, i) => ({ userId: id, status: i < 4 ? "joined" : "waitlist", joinedAt: i })),
    teams: { a: ["host", "sam"], b: ["lee", "dev"], subs: [], joker: null, version: 1 },
    oddMode: "sub",
    pins: { sam: "a" },
    adjustments: {},
    log: [],
    minutes: 60,
    rotateEvery: 10,
    refereeId: "ref",
    clock: { running: false, elapsed: 0, since: null },
    events: [],
    result: null,
    ...over,
  };
  const players = Object.fromEntries(PLAYERS.map((p) => [p.id, p]));
  box.set(KEY, JSON.stringify({ userId, players, matches: [match], books: {} }));
}
const saved = (): Match => JSON.parse(box.get(KEY)!).matches[0];
const as = (userId: string) => box.set(KEY, JSON.stringify({ ...JSON.parse(box.get(KEY)!), userId }));

beforeEach(() => box.clear());

describe("leaving a match", () => {
  it("keeps the draft teams when someone leaves the waitlist", () => {
    setup();
    actions.leave("m", "wait");
    expect(saved().participants.map((p) => p.userId)).toEqual(["host", "sam", "lee", "dev"]);
    expect(saved().teams?.a).toEqual(["host", "sam"]);
    expect(saved().pins).toEqual({ sam: "a" });
  });

  it("and when the host takes them off it", () => {
    setup();
    actions.removePlayer("m", "wait");
    expect(saved().teams?.a).toEqual(["host", "sam"]);
    expect(saved().log[0].detail).toBe("Removed Wen from the match");
  });

  it("still clears them when a player with a place goes, and fills the place", () => {
    for (const go of [() => actions.leave("m", "sam"), () => actions.removePlayer("m", "sam")]) {
      setup();
      go();
      expect(saved().teams).toBeNull();
      expect(saved().pins).toEqual({});
      expect(saved().participants.find((p) => p.userId === "wait")?.status).toBe("joined");
    }
  });
});

describe("the rating log", () => {
  const rate = (id: string, v: number) =>
    actions.adjustRating("m", id, { stats: { pace: v, stamina: v, shooting: v, passing: v, dribbling: v, defending: v }, gk: 40 });
  const lines = () => saved().log.map((l) => l.detail);

  it("keeps a line each for Sam and Sam Lee, whichever is rated first", () => {
    for (const [first, second] of [["lee", "sam"], ["sam", "lee"]]) {
      setup();
      rate(first, 70);
      rate(second, 80);
      expect(lines()).toHaveLength(2);
      expect(lines().filter((l) => l.startsWith("Rated Sam Lee "))).toHaveLength(1);
    }
  });

  it("still gathers one dragged slider into a single line", () => {
    setup();
    for (const v of [61, 65, 70]) rate("sam", v);
    expect(lines()).toEqual(["Rated Sam 70 (profile says 60)"]);
    rate("lee", 50);
    rate("sam", 72);
    expect(lines()).toHaveLength(3);
  });
});

describe("rating after the teams are locked", () => {
  const rating = (v: number) => ({ stats: { pace: v, stamina: v, shooting: v, passing: v, dribbling: v, defending: v }, gk: 40 });
  const book = () => JSON.parse(box.get(KEY)!).books.host ?? {};

  it("is saved for next time, and leaves this match as it was", () => {
    setup();
    actions.adjustRating("m", "sam", rating(70));
    actions.lock("m");
    const locked = saved();
    actions.adjustRating("m", "sam", rating(40));
    actions.adjustRating("m", "dev", rating(90));
    expect(saved()).toEqual(locked);
    expect(saved().adjustments.sam.stats.pace).toBe(70);
    expect(book().sam.stats.pace).toBe(40);
    expect(book().dev.stats.pace).toBe(90);
  });

  it("can be taken back, which only forgets the saved rating", () => {
    setup();
    actions.adjustRating("m", "sam", rating(70));
    actions.lock("m");
    actions.adjustRating("m", "sam", null);
    expect(book().sam).toBeUndefined();
    expect(saved().adjustments.sam.stats.pace).toBe(70);
  });

  it("can be used in this match once the host unlocks the teams", () => {
    setup();
    actions.lock("m");
    actions.adjustRating("m", "sam", rating(40));
    actions.applySavedRatings("m");
    expect(saved().adjustments).toEqual({});
    actions.unlock("m");
    actions.applySavedRatings("m");
    expect(saved().adjustments.sam.stats.pace).toBe(40);
  });
});

describe("the match length", () => {
  const details = { title: "T", venue: "V", datetime: "2030-01-01T20:00", perSide: 3, maxPlayers: 6, fee: 0, visibility: "public" as const };

  it("is set when the match is created", () => {
    setup();
    const id = actions.createMatch({ ...details, minPlayers: 6, oddMode: "sub", minutes: 30 });
    const all: Match[] = JSON.parse(box.get(KEY)!).matches;
    expect(all.find((m) => m.id === id)?.minutes).toBe(30);
  });

  it("can be changed later without subs, even with the teams locked, and is logged", () => {
    setup();
    actions.lock("m");
    actions.editMatch("m", { ...details, minutes: 40 });
    expect(saved().minutes).toBe(40);
    expect(saved().log[0].detail).toBe("Set the length to 40 minutes");
  });
});

describe("goals when the teams change", () => {
  const swapped = { a: ["host", "dev"], b: ["lee", "sam"], subs: [], joker: null, version: 2 };
  const events = [goal("1", "a", "sam"), goal("2", "a", null), goal("3", "b", "lee")];

  it("stay put unless the host moves them", () => {
    setup({ teams: swapped, events });
    actions.lock("m");
    expect(saved().status).toBe("locked");
    expect(saved().events.map((e) => e.side)).toEqual(["a", "a", "b"]);
    expect(saved().log.map((l) => l.detail)).toEqual(["Locked the teams"]);
  });

  it("move with their scorers when asked to, and say so", () => {
    setup({ teams: swapped, events });
    actions.lock("m", true);
    expect(saved().events.map((e) => e.side)).toEqual(["b", "a", "b"]);
    expect(saved().log[0].detail).toBe("Moved 1 goal with its scorer, making it 1–2");
  });
});

describe("the clock", () => {
  const running = () => ({ running: true, elapsed: 60_000, since: Date.now() - 5_000 });
  const stopped = () => {
    const { clock } = saved();
    expect(clock).toMatchObject({ running: false, since: null });
    expect(clock.elapsed).toBeGreaterThanOrEqual(65_000);
    expect(clock.elapsed).toBeLessThan(67_000);
  };

  it("stops, with its time kept, when the referee steps down or is removed", () => {
    for (const who of ["ref", "host"]) {
      setup({ status: "locked", clock: running() }, who);
      actions.clearReferee("m");
      expect(saved().refereeId).toBeNull();
      stopped();
    }
  });

  it("carries on from there with the next referee", () => {
    setup({ status: "locked", clock: running(), participants: [{ userId: "host", status: "joined", joinedAt: 0 }] }, "ref");
    actions.clearReferee("m");
    as("dev");
    actions.becomeReferee("m");
    actions.clock("m", "start");
    expect(saved()).toMatchObject({ refereeId: "dev", clock: { running: true } });
    expect(saved().clock.elapsed).toBeGreaterThanOrEqual(65_000);
  });

  it("stops when the match is cancelled, and can't be started again", () => {
    setup({ status: "locked", clock: running() });
    actions.cancel("m");
    expect(saved().status).toBe("cancelled");
    stopped();
    as("ref");
    actions.clock("m", "start");
    expect(saved().clock.running).toBe(false);
  });
});
