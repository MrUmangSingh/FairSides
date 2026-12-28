import { DRILLS, FOCUS_LABELS, drillById, type Drill, type DrillKind, type Focus, type Level, type Place } from "./drills";
import { OVR_WEIGHTS, ovrFor } from "./ratings";
import { POSITION_LABELS, STAT_KEYS, type Player, type Position, type StatKey } from "./types";

/** The parts of a card a training plan is made from. The name isn't one of them. */
export type Trainee = Pick<Player, "id" | "stats" | "gk" | "primaryPos" | "secondaryPos" | "foot" | "playstyle">;

// ---------------------------------------------------------------- setup

export const DAYS = [2, 3, 4, 5] as const;
export const SESSION_MINUTES = [20, 30, 45, 60] as const;
export type SessionMinutes = (typeof SESSION_MINUTES)[number];

export interface TrainingPrefs {
  /** Sessions a week. */
  days: number;
  minutes: SessionMinutes;
  place: Place;
  /** Trains with somebody else. */
  partner: boolean;
}

export const DEFAULT_PREFS: TrainingPrefs = { days: 3, minutes: 30, place: "park", partner: false };

/** Preferences from storage, with anything missing or odd put back to the default. */
export function cleanPrefs(raw: unknown): TrainingPrefs {
  const from = (raw ?? {}) as Partial<Record<keyof TrainingPrefs, unknown>>;
  const pick = <T,>(options: readonly T[], value: unknown, fallback: T) => options.find((o) => o === value) ?? fallback;
  return {
    days: pick<number>(DAYS, from.days, DEFAULT_PREFS.days),
    minutes: pick(SESSION_MINUTES, from.minutes, DEFAULT_PREFS.minutes),
    place: pick<Place>(["home", "park", "pitch"], from.place, DEFAULT_PREFS.place),
    partner: from.partner === true,
  };
}

// ---------------------------------------------------------------- what to work on

/** A keeper's overall is their goalkeeping alone, so the rest goes by what helps in goal. */
const KEEPER_SUPPORT: Partial<Record<StatKey, [weight: number, why: string]>> = {
  passing: [0.35, "Better kicks and throws start your team's attacks"],
  pace: [0.3, "Quicker first steps get you across the goal and off your line"],
  stamina: [0.2, "You stay sharp for the shot in the last minute"],
  defending: [0.15, "Reading the game stops chances before they become shots"],
};

const STYLE_NUDGE = 1.15;
const NUDGED: Record<Player["playstyle"], StatKey[]> = {
  attacking: ["shooting", "dribbling"],
  balanced: [],
  defensive: ["defending", "stamina"],
};

export interface FocusPick {
  focus: Focus;
  rating: number;
  why: string;
}

const ratingOf = (p: Trainee, focus: StatKey | "gk") => (focus === "gk" ? p.gk : p.stats[focus]);

/** "+10 passing lifts your overall by 2.6 as a midfielder". */
function gainText(p: Trainee, focus: StatKey | "gk", pos: Position): string {
  const step = Math.min(10, 99 - ratingOf(p, focus));
  const label = FOCUS_LABELS[focus].toLowerCase();
  if (step <= 0) return `Your ${label} is as high as it goes, so keep it there`;
  const after = focus === "gk" ? ovrFor(p.stats, p.gk + step, pos) : ovrFor({ ...p.stats, [focus]: p.stats[focus] + step }, p.gk, pos);
  const gain = Math.round((after - ovrFor(p.stats, p.gk, pos)) * 10) / 10;
  return `+${step} ${label} lifts your overall by ${gain} as a ${POSITION_LABELS[pos].toLowerCase()}`;
}

/**
 * The three things worth training most: how much each counts for the player's position,
 * times how much room there is left to improve. The second position and playstyle nudge it.
 */
export function priorities(p: Trainee): FocusPick[] {
  const pick = (focus: StatKey | "gk", why: string): FocusPick => ({ focus, rating: ratingOf(p, focus), why });
  const byScore = (score: (k: StatKey) => number) =>
    STAT_KEYS.filter((k) => score(k) > 0).toSorted((a, b) => score(b) - score(a));
  const room = (k: StatKey) => 99 - p.stats[k];

  if (p.primaryPos === "GK") {
    const rest = byScore((k) => (KEEPER_SUPPORT[k]?.[0] ?? 0) * room(k));
    return [pick("gk", gainText(p, "gk", "GK")), ...rest.map((k) => pick(k, KEEPER_SUPPORT[k]![1]))].slice(0, 3);
  }

  const pos = p.primaryPos;
  const second = p.secondaryPos && p.secondaryPos !== "GK" ? p.secondaryPos : pos;
  const score = (k: StatKey) => {
    const weight = OVR_WEIGHTS[pos][k] * 0.75 + OVR_WEIGHTS[second][k] * 0.25;
    return weight * (NUDGED[p.playstyle].includes(k) ? STYLE_NUDGE : 1) * room(k);
  };
  const ranked = byScore(score);
  // Someone rated 99 for everything still gets a plan.
  const top = [...ranked, ...STAT_KEYS.filter((k) => !ranked.includes(k))].slice(0, 3).map((k) => pick(k, gainText(p, k, pos)));
  if (p.secondaryPos === "GK") top[2] = pick("gk", "You go in goal as your second position");
  return top;
}

export const levelOf = (rating: number): Level => (rating < 50 ? 1 : rating < 75 ? 2 : 3);

/** One-footed players have a foot to bring up; the card doesn't rate it, so it counts as a beginner's. */
export const weakFootOf = (p: Pick<Trainee, "foot">) => (p.foot === "both" ? null : p.foot === "left" ? "right" : "left");

const levelFor = (p: Trainee, focus: Focus): Level => (focus === "weakFoot" ? 1 : levelOf(ratingOf(p, focus)));

// ---------------------------------------------------------------- the week

export interface Block {
  /** Drill id. */
  id: string;
  minutes: number;
}

export interface Session {
  /** Its place in the week, from 0. */
  slot: number;
  title: string;
  minutes: number;
  blocks: Block[];
}

/** How a session's time is shared out. Each row adds up to the session exactly. */
export const SHAPES: Record<SessionMinutes, { warmup: number; skill: [count: number, each: number]; strength: [count: number, each: number]; cooldown: number }> = {
  20: { warmup: 4, skill: [1, 8], strength: [1, 5], cooldown: 3 },
  30: { warmup: 5, skill: [2, 8], strength: [1, 5], cooldown: 4 },
  45: { warmup: 6, skill: [3, 9], strength: [1, 7], cooldown: 5 },
  60: { warmup: 8, skill: [4, 9], strength: [2, 5], cooldown: 6 },
};

/** A repeatable random order: the same text always gives the same shuffle. */
function shuffled<T>(items: T[], seedText: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  const next = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Drills for one focus that suit this place and company, and aren't too hard. A strong player
 * can be given a simpler drill: they do its harder version (see `versionFor`).
 */
export function drillsFor(focus: Focus, level: Level, prefs: Pick<TrainingPrefs, "place" | "partner">): Drill[] {
  return DRILLS.filter(
    (d) => d.trains.includes(focus) && d.places.includes(prefs.place) && (prefs.partner || !d.partner) && d.level - level <= 1,
  );
}

/** What each skill drill of the week trains, session by session. */
function focusPlan(p: Trainee, days: number, perSession: number): Focus[][] {
  const [a, b, c] = priorities(p).map((x) => x.focus);
  const mains = [a, b, c, a, b];
  const week = Array.from({ length: days }, (_, s) => {
    const main = mains[s % mains.length];
    const others = [a, b, c].filter((f) => f !== main);
    return [main, ...others, main].slice(0, perSession);
  });
  if (weakFootOf(p)) week[days - 1][perSession - 1] = "weakFoot";
  return week;
}

/** The week's sessions. The same card, setup and week always give the same plan. */
export function weeklyPlan(p: Trainee, prefs: TrainingPrefs, week: string): Session[] {
  const shape = SHAPES[prefs.minutes];
  const seed = `${p.id}|${week}`;
  const queues = new Map<string, Drill[]>();

  /**
   * The next drill from a list, which goes round in its own order through the week. Skips any
   * already in the session: a drill can train two skills, so two lists can both offer it.
   */
  const take = (key: string, options: Drill[], used: Block[]): Drill => {
    const unused = (d: Drill) => !used.some((b) => b.id === d.id);
    let queue = queues.get(key) ?? [];
    if (!queue.some(unused)) queue = [...queue, ...options];
    const drill = queue.find(unused);
    if (!drill) return take("spare", shuffled(drillsAnywhere, `${seed}|spare`), used);
    queues.set(key, queue.filter((_, i) => i !== queue.indexOf(drill)));
    return drill;
  };
  /** For the rare session that has already used everything a skill has to offer. */
  const drillsAnywhere = DRILLS.filter((d) => d.kind === "skill" && !d.partner && d.level < 3 && d.places.includes(prefs.place));
  /** Drills near the player's level and made for this skill first; simpler ones, and those it only helps with, after. */
  const skill = (focus: Focus) => {
    const level = levelFor(p, focus);
    const later = (d: Drill) => Number(level - d.level > 1) * 2 + Number(d.trains[0] !== focus);
    return shuffled(drillsFor(focus, level, prefs), `${seed}|${focus}`).toSorted((x, y) => later(x) - later(y));
  };
  const body = (kind: DrillKind) => shuffled(DRILLS.filter((d) => d.kind === kind && d.places.includes(prefs.place)), `${seed}|${kind}`);

  return focusPlan(p, prefs.days, shape.skill[0]).map((focuses, slot) => {
    const blocks: Block[] = [];
    const add = (drill: Drill, minutes: number) => blocks.push({ id: drill.id, minutes });
    add(take("warmup", body("warmup"), blocks), shape.warmup);
    for (const focus of focuses) add(take(focus, skill(focus), blocks), shape.skill[1]);
    for (let i = 0; i < shape.strength[0]; i++) add(take("strength", body("strength"), blocks), shape.strength[1]);
    add(take("cooldown", body("cooldown"), blocks), shape.cooldown);
    return { slot, title: FOCUS_LABELS[focuses[0]], minutes: prefs.minutes, blocks };
  });
}

/** Which version of a drill to try: the easier one for beginners at it, the harder one for the best. */
export function versionFor(p: Trainee, drill: Drill): "easier" | "harder" | null {
  if (drill.kind !== "skill") return null;
  const gap = levelFor(p, drill.trains[0]) - drill.level;
  return gap < 0 ? "easier" : gap > 0 ? "harder" : null;
}

// ---------------------------------------------------------------- progress

export interface DoneSession extends Session {
  /** The Monday of its week, YYYY-MM-DD. */
  week: string;
  at: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The Monday that starts this date's week, going by the clock on the player's device. */
export const weekOf = (date: Date): string =>
  dayKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)));

export function weekBefore(week: string): string {
  const [y, m, d] = week.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d - 7));
}

/**
 * The plan with what has been done filled in. A finished session shows the drills it was
 * done with, even if the card or the setup has changed since.
 */
export function withProgress(plan: Session[], done: DoneSession[], week: string): (Session & { done: boolean })[] {
  // A drill taken out of the library since then is left out, and so is a session with none left.
  const known = done.filter((d) => d.week === week).map((d) => ({ ...d, blocks: d.blocks.filter((b) => drillById(b?.id)) }));
  const here = new Map(known.map((d) => [d.slot, d]));
  const extra = [...here.values()].filter((d) => d.slot >= plan.length && d.blocks.length > 0).toSorted((a, b) => a.slot - b.slot);
  const shown = (s: Session) => {
    const was = here.get(s.slot);
    return was?.blocks.length ? was : s;
  };
  return [...plan.map(shown), ...extra].map((s) => ({
    slot: s.slot,
    title: s.title,
    minutes: s.minutes,
    blocks: s.blocks,
    done: here.has(s.slot),
  }));
}

/** Weeks in a row with at least one session. This week only counts once it has one. */
export function streak(done: Pick<DoneSession, "week">[], week: string): number {
  const active = new Set(done.map((d) => d.week));
  let at = active.has(week) ? week : weekBefore(week);
  let n = 0;
  while (active.has(at)) {
    n++;
    at = weekBefore(at);
  }
  return n;
}
