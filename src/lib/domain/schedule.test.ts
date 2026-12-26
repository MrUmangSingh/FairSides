import { describe, expect, it } from "vitest";
import { inThePast, matchOver } from "./schedule";

const match = { datetime: "2026-12-27T20:00", minutes: 60, status: "open" as const };
const at = (local: string) => new Date(local).getTime();

describe("matchOver", () => {
  it("keeps a match current through play and two hours after", () => {
    expect(matchOver(match, at("2026-12-27T19:00"))).toBe(false);
    expect(matchOver(match, at("2026-12-27T20:30"))).toBe(false);
    expect(matchOver(match, at("2026-12-27T22:59"))).toBe(false);
    expect(matchOver(match, at("2026-12-27T23:01"))).toBe(true);
  });

  it("allows for longer matches", () => {
    expect(matchOver({ ...match, minutes: 90 }, at("2026-12-27T23:01"))).toBe(false);
  });

  it("goes by status when a match was marked completed, and never hides one with no readable time", () => {
    expect(matchOver({ ...match, status: "completed" }, at("2026-12-27T19:00"))).toBe(true);
    expect(matchOver({ ...match, datetime: "x" }, at("2030-01-01T00:00"))).toBe(false);
  });
});

it("inThePast compares a typed kick-off with now", () => {
  expect(inThePast("2026-12-27T20:00", at("2026-12-27T20:01"))).toBe(true);
  expect(inThePast("2026-12-27T20:00", at("2026-12-27T19:59"))).toBe(false);
});
