import { hasStarted, summarise } from "./referee";
import { inThePast } from "./schedule";
import type { Match, Score, Side } from "./types";

/** The most goals one side can have, as the database checks too. */
export const MAX_GOALS = 99;

/** Whether the match can be ended: the teams are locked and it has kicked off, by any sign of it. */
export function canFinish(m: Pick<Match, "status" | "clock" | "events" | "datetime">, now: number): boolean {
  return m.status === "locked" && (hasStarted(m.clock) || m.events.length > 0 || inThePast(m.datetime, now));
}

/** The final score once there is one; until then, the goals recorded so far. */
export const scoreOf = (m: Pick<Match, "result" | "events">): Score => m.result ?? summarise(m.events).score;

export function winner({ a, b }: Score): Side | null {
  return a === b ? null : a > b ? "a" : "b";
}

/**
 * Whether this can be the final score. It may have more goals than were recorded (the
 * referee can miss one) but not fewer, or the list of scorers would contradict it.
 */
export function validScore(score: Score, recorded: Score): boolean {
  return (["a", "b"] as const).every(
    (side) => Number.isInteger(score[side]) && score[side] >= recorded[side] && score[side] <= MAX_GOALS,
  );
}
