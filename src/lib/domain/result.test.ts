import { describe, expect, it } from "vitest";
import { STOPPED, startClock } from "./referee";
import { canFinish, scoreOf, validScore, winner } from "./result";
import type { MatchEvent } from "./types";

const goal = (side: "a" | "b"): MatchEvent => ({ id: side, at: 0, minute: 1, kind: "goal", side, playerId: null });
const at = (local: string) => new Date(local).getTime();

describe("canFinish", () => {
  const match = { status: "locked" as const, clock: STOPPED, events: [], datetime: "2026-12-27T20:00" };
  const before = at("2026-12-27T19:00");

  it("waits for the match to kick off", () => {
    expect(canFinish(match, before)).toBe(false);
    expect(canFinish(match, at("2026-12-27T20:01"))).toBe(true);
  });

  it("goes by the referee when the match starts early", () => {
    expect(canFinish({ ...match, clock: startClock(STOPPED, before) }, before)).toBe(true);
    expect(canFinish({ ...match, events: [goal("a")] }, before)).toBe(true);
  });

  it("needs locked teams, and only happens once", () => {
    const later = at("2026-12-28T20:00");
    for (const status of ["open", "completed", "cancelled"] as const) {
      expect(canFinish({ ...match, status }, later)).toBe(false);
    }
  });
});

it("scoreOf uses the final score over the recorded goals", () => {
  const events = [goal("a"), goal("a"), goal("b")];
  expect(scoreOf({ result: null, events })).toEqual({ a: 2, b: 1 });
  expect(scoreOf({ result: { a: 4, b: 3 }, events })).toEqual({ a: 4, b: 3 });
  expect(scoreOf({ result: { a: 0, b: 0 }, events: [] })).toEqual({ a: 0, b: 0 });
});

it("winner names the side ahead, or nobody", () => {
  expect(winner({ a: 2, b: 1 })).toBe("a");
  expect(winner({ a: 0, b: 1 })).toBe("b");
  expect(winner({ a: 3, b: 3 })).toBeNull();
});

it("validScore allows missed goals but never fewer than recorded", () => {
  const recorded = { a: 2, b: 1 };
  expect(validScore({ a: 2, b: 1 }, recorded)).toBe(true);
  expect(validScore({ a: 5, b: 1 }, recorded)).toBe(true);
  expect(validScore({ a: 1, b: 1 }, recorded)).toBe(false);
  expect(validScore({ a: 2, b: 0 }, recorded)).toBe(false);
  expect(validScore({ a: 100, b: 1 }, recorded)).toBe(false);
  expect(validScore({ a: NaN, b: 1 }, recorded)).toBe(false);
  expect(validScore({ a: 2.5, b: 1 }, recorded)).toBe(false);
});
