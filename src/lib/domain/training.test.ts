import { describe, expect, it } from "vitest";
import { DRILLS, drillById, type Focus, type Level, type Place } from "./drills";
import { poseAt, type Key } from "./drill-scenes";
import {
  DAYS,
  DEFAULT_PREFS,
  SESSION_MINUTES,
  SHAPES,
  cleanPrefs,
  drillsFor,
  levelOf,
  priorities,
  streak,
  versionFor,
  weekBefore,
  weekOf,
  weeklyPlan,
  withProgress,
  type DoneSession,
  type Session,
  type Trainee,
  type TrainingPrefs,
} from "./training";
import type { Stats } from "./types";

const flat = (n: number): Stats => ({ pace: n, stamina: n, shooting: n, passing: n, dribbling: n, defending: n });
const trainee = (over: Partial<Trainee> = {}): Trainee => ({
  id: "p1",
  stats: flat(60),
  gk: 40,
  primaryPos: "MID",
  secondaryPos: null,
  foot: "right",
  playstyle: "balanced",
  ...over,
});
const WEEK = "2026-12-28";
const PLACES: Place[] = ["home", "park", "pitch"];
const FOCUSES: Focus[] = ["pace", "stamina", "shooting", "passing", "dribbling", "defending", "gk", "weakFoot"];
const skills = (p: Trainee, prefs: TrainingPrefs = DEFAULT_PREFS, week = WEEK) =>
  weeklyPlan(p, prefs, week).map((s) => s.blocks.map((b) => drillById(b.id)!).filter((d) => d.kind === "skill"));

describe("what to work on", () => {
  it("follows the position when every stat is the same", () => {
    expect(priorities(trainee({ primaryPos: "FWD" })).map((x) => x.focus)).toEqual(["shooting", "dribbling", "pace"]);
    expect(priorities(trainee({ primaryPos: "MID" }))[0].focus).toBe("passing");
    expect(priorities(trainee({ primaryPos: "DEF" }))[0].focus).toBe("defending");
  });

  it("moves on from a skill that is already strong", () => {
    const p = trainee({ primaryPos: "FWD", stats: { ...flat(60), shooting: 95 } });
    expect(priorities(p).map((x) => x.focus)).not.toContain("shooting");
  });

  it("says what ten more points are worth, by the card's own sums", () => {
    expect(priorities(trainee())[0].why).toBe("+10 passing lifts your overall by 2.6 as a midfielder");
  });

  it("doesn't promise points past 99", () => {
    const p = trainee({ stats: { ...flat(99), passing: 95 } });
    expect(priorities(p)[0]).toMatchObject({ focus: "passing", why: "+4 passing lifts your overall by 1 as a midfielder" });
  });

  it("still finds three things for someone rated 99 at everything", () => {
    const top = priorities(trainee({ stats: flat(99) }));
    expect(new Set(top.map((x) => x.focus)).size).toBe(3);
  });

  it("puts goalkeeping first for a keeper, and third for a stand-in", () => {
    expect(priorities(trainee({ primaryPos: "GK" })).map((x) => x.focus)).toEqual(["gk", "passing", "pace"]);
    expect(priorities(trainee({ secondaryPos: "GK" }))[2].focus).toBe("gk");
  });

  it("lets playstyle tip a close call", () => {
    const p = { primaryPos: "MID", stats: { ...flat(60), passing: 90 } } as const;
    expect(priorities(trainee({ ...p, playstyle: "defensive" }))[0].focus).toBe("stamina");
    expect(priorities(trainee({ ...p, playstyle: "attacking" }))[0].focus).toBe("dribbling");
  });
});

describe("the drill library", () => {
  it("has a unique id and full instructions for every drill", () => {
    expect(new Set(DRILLS.map((d) => d.id)).size).toBe(DRILLS.length);
    for (const d of DRILLS) {
      expect(d.id).toMatch(/^[a-z0-9-]+$/);
      expect(d.steps.length, d.id).toBeGreaterThanOrEqual(3);
      for (const text of [d.name, d.kit, d.reps, d.tip, d.easier, d.harder]) expect(text, d.id).not.toBe("");
      if (d.kind === "skill") expect(d.scene, `${d.id} has a demo`).toBeDefined();
    }
  });

  it("covers every skill at every level, wherever and with whoever you train", () => {
    for (const focus of FOCUSES)
      for (const level of [1, 2, 3] as Level[])
        for (const place of PLACES)
          expect(drillsFor(focus, level, { place, partner: false }).length, `${focus} ${level} ${place}`).toBeGreaterThanOrEqual(3);
  });

  it("has demos that run forward in time and loop without anyone jumping across the pitch", () => {
    for (const d of DRILLS) {
      if (!d.scene) continue;
      expect(d.scene.actors.some((a) => a.kind === "you"), d.id).toBe(true);
      for (const [from, to] of d.scene.resets ?? []) {
        expect(to, `${d.id} walks back after it starts`).toBeGreaterThan(from);
        expect(to, `${d.id} is back before it starts again`).toBeLessThanOrEqual(d.scene.loop + 0.02);
      }
      for (const { keys, kind } of d.scene.actors) {
        for (let i = 1; i < keys.length; i++) expect(keys[i][0], `${d.id} ${kind} key ${i}`).toBeGreaterThanOrEqual(keys[i - 1][0]);
        expect(keys.at(-1)![0], `${d.id} ${kind}`).toBeLessThanOrEqual(d.scene.loop + 0.01);
        expect(keys.flat().every(Number.isFinite), d.id).toBe(true);
        if (kind === "ball") continue; // the next ball can appear at the start
        const [, x0, z0] = keys[0];
        const [, x1, z1] = keys.at(-1)!;
        expect(Math.hypot(x1 - x0, z1 - z0), `${d.id} ${kind} returns to the start`).toBeLessThan(0.01);
        for (let i = 1; i < keys.length; i++) {
          const far = Math.hypot(keys[i][1] - keys[i - 1][1], keys[i][2] - keys[i - 1][2]);
          // The quickest runs are 1.15 units a second; dives and bounds are a little faster.
          expect(far, `${d.id} ${kind} speed at key ${i}`).toBeLessThanOrEqual(1.5 * (keys[i][0] - keys[i - 1][0]) + 0.001);
        }
      }
    }
  });
});

describe("where things are in a demo", () => {
  const keys: Key[] = [[0, 0, 0], [1, 2, 0], [2, 2, 4, 0.5]];
  it("moves between points, and rises on an arc", () => {
    expect(poseAt(keys, 0.5)).toMatchObject({ x: 1, y: 0, z: 0, vx: 2, vz: 0 });
    expect(poseAt(keys, 1.5)).toMatchObject({ x: 2, y: 0.5, z: 2 });
  });
  it("waits at both ends", () => {
    expect(poseAt(keys, -1)).toMatchObject({ x: 0, z: 0, vx: 0 });
    expect(poseAt(keys, 9)).toMatchObject({ x: 2, y: 0, z: 4, vz: 0 });
  });
});

describe("the weekly plan", () => {
  const everySetup = PLACES.flatMap((place) =>
    [true, false].flatMap((partner) => DAYS.flatMap((days) => SESSION_MINUTES.map((minutes): TrainingPrefs => ({ place, partner, days, minutes })))),
  );
  const everyone = [
    trainee(),
    trainee({ id: "gk", primaryPos: "GK", gk: 82 }),
    trainee({ id: "low", stats: flat(20), primaryPos: "DEF", foot: "left" }),
    trainee({ id: "top", stats: flat(95), primaryPos: "FWD", foot: "both" }),
  ];

  it("fills the time exactly, and only with drills that suit the setup", () => {
    for (const m of SESSION_MINUTES) {
      const s = SHAPES[m];
      expect(s.warmup + s.skill[0] * s.skill[1] + s.strength[0] * s.strength[1] + s.cooldown).toBe(m);
    }
    for (const p of everyone)
      for (const prefs of everySetup) {
        const plans = ["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18"].map((w) => weeklyPlan(p, prefs, w));
        for (const plan of plans) expect(plan).toHaveLength(prefs.days);
        for (const s of plans.flat()) {
          expect(s.blocks.reduce((n, b) => n + b.minutes, 0)).toBe(prefs.minutes);
          expect(new Set(s.blocks.map((b) => b.id)).size, "no drill twice in a session").toBe(s.blocks.length);
          const drills = s.blocks.map((b) => drillById(b.id)!);
          expect(drills[0].kind).toBe("warmup");
          expect(drills.at(-1)!.kind).toBe("cooldown");
          for (const d of drills) {
            expect(d.places, d.id).toContain(prefs.place);
            if (!prefs.partner) expect(d.partner, d.id).toBeFalsy();
          }
        }
      }
  });

  it("stays the same all week and changes the next", () => {
    const p = trainee();
    expect(weeklyPlan(p, DEFAULT_PREFS, WEEK)).toEqual(weeklyPlan(p, DEFAULT_PREFS, WEEK));
    expect(weeklyPlan(p, DEFAULT_PREFS, WEEK)).not.toEqual(weeklyPlan(p, DEFAULT_PREFS, "2027-01-04"));
  });

  it("starts the week on the top priority", () => {
    expect(weeklyPlan(trainee(), DEFAULT_PREFS, WEEK)[0].title).toBe("Passing");
    expect(weeklyPlan(trainee({ primaryPos: "GK" }), DEFAULT_PREFS, WEEK)[0].title).toBe("Goalkeeping");
  });

  it("works on the weak foot every week, unless both are strong", () => {
    for (const prefs of everySetup) {
      const last = skills(trainee(), prefs).at(-1)!.at(-1)!;
      expect(last.trains).toContain("weakFoot");
    }
    const titles = weeklyPlan(trainee({ foot: "both" }), { ...DEFAULT_PREFS, minutes: 20, days: 5 }, WEEK).map((s) => s.title);
    expect(titles).not.toContain("Weak foot");
  });

  it("gives every skill drill of the session something the player needs", () => {
    for (const p of everyone)
      for (const prefs of everySetup) {
        const wanted: Focus[] = [...priorities(p).map((x) => x.focus), "weakFoot"];
        for (const d of skills(p, prefs).flat()) expect(d.trains.some((f) => wanted.includes(f)), d.id).toBe(true);
      }
  });

  it("matches drills to the player's level", () => {
    expect(levelOf(49)).toBe(1);
    expect(levelOf(50)).toBe(2);
    expect(levelOf(75)).toBe(3);
    const low = skills(trainee({ stats: flat(30), foot: "both" })).flat();
    expect(low.every((d) => d.level <= 2)).toBe(true);
    const drill = drillById("cone-weave")!;
    expect(versionFor(trainee({ stats: flat(80) }), drill)).toBe("harder");
    expect(versionFor(trainee({ stats: flat(30) }), drill)).toBeNull();
    expect(versionFor(trainee({ stats: flat(30) }), drillById("tight-weave")!)).toBe("easier");
  });
});

describe("the setup", () => {
  it("falls back to the defaults for anything it can't use", () => {
    expect(cleanPrefs(null)).toEqual(DEFAULT_PREFS);
    expect(cleanPrefs({ days: 9, minutes: "30", place: "moon", partner: "yes" })).toEqual(DEFAULT_PREFS);
    expect(cleanPrefs({ days: 5, minutes: 60, place: "home", partner: true })).toEqual({ days: 5, minutes: 60, place: "home", partner: true });
  });
});

describe("a finished session whose drills are gone", () => {
  const plan: Session[] = [{ slot: 0, title: "Passing", minutes: 30, blocks: [{ id: "cone-weave", minutes: 8 }] }];
  const was = (slot: number, ids: string[]) => ({ slot, title: "Old", minutes: 30, week: "2026-12-28", at: 0, blocks: ids.map((id) => ({ id, minutes: 5 })) });

  it("leaves out only the missing drills", () => {
    const [s] = withProgress(plan, [was(0, ["retired-drill", "toe-taps"])], "2026-12-28");
    expect(s.blocks.map((b) => b.id)).toEqual(["toe-taps"]);
  });
  it("still counts as done, and never shows an empty session", () => {
    const out = withProgress(plan, [was(0, ["retired-drill"]), was(4, ["retired-drill"])], "2026-12-28");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ done: true, title: "Passing", blocks: plan[0].blocks });
  });
});

describe("progress", () => {
  const done = (week: string, slot = 0): DoneSession => ({
    week,
    slot,
    title: "Dribbling",
    minutes: 20,
    blocks: [{ id: "cone-weave", minutes: 8 }],
    at: 1,
  });

  it("starts weeks on Monday", () => {
    expect(weekOf(new Date(2026, 11, 28, 0, 5))).toBe("2026-12-28");
    expect(weekOf(new Date(2027, 0, 3, 23, 55))).toBe("2026-12-28");
    expect(weekOf(new Date(2027, 0, 4))).toBe("2027-01-04");
    expect(weekBefore("2027-01-04")).toBe("2026-12-28");
  });

  it("keeps a finished session as it was done", () => {
    const plan = weeklyPlan(trainee(), DEFAULT_PREFS, WEEK);
    const week = withProgress(plan, [done(WEEK, 1), done("2026-12-21", 0)], WEEK);
    expect(week.map((s) => s.done)).toEqual([false, true, false]);
    expect(week[1].blocks).toEqual([{ id: "cone-weave", minutes: 8 }]);
    expect(week[0].blocks).toEqual(plan[0].blocks);
  });

  it("still shows a finished session after the week is cut shorter", () => {
    const plan = weeklyPlan(trainee(), { ...DEFAULT_PREFS, days: 2 }, WEEK);
    expect(withProgress(plan, [done(WEEK, 4)], WEEK).map((s) => [s.slot, s.done])).toEqual([[0, false], [1, false], [4, true]]);
  });

  it("counts weeks in a row, without breaking on a week that has just begun", () => {
    expect(streak([], WEEK)).toBe(0);
    expect(streak([done("2026-12-21"), done("2026-12-14")], WEEK)).toBe(2);
    expect(streak([done(WEEK), done(WEEK, 1), done("2026-12-21")], WEEK)).toBe(2);
    expect(streak([done("2026-12-14")], WEEK)).toBe(0);
  });
});
