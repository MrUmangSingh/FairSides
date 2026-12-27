import type { Match } from "./types";

/** The match lengths, in minutes, a host can pick from. The referee's whistles go by it. */
export const MATCH_LENGTHS = [20, 30, 40, 50, 60, 70, 80, 90];

/** Games start late and run over, so a match stays current for a while after its last minute. */
const GRACE_MS = 2 * 60 * 60 * 1000;

/** Whether a match has been played, going by its kick-off time and length. */
export function matchOver(m: Pick<Match, "datetime" | "minutes" | "status">, now: number): boolean {
  if (m.status === "completed") return true;
  const kickOff = new Date(m.datetime).getTime();
  return Number.isFinite(kickOff) && now > kickOff + m.minutes * 60_000 + GRACE_MS;
}

/** Whether a kick-off time (as typed into the form) has already gone. */
export const inThePast = (datetime: string, now: number) => new Date(datetime).getTime() < now;
