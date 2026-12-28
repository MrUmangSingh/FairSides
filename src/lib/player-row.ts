import { cleanStats } from "./domain/ratings";
import type { Player } from "./domain/types";

/* eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows arrive untyped from PostgREST */
type Row = Record<string, any>;

/** A row of the players table as the app uses it. Shared by the browser and the server. */
export const toPlayer = (r: Row): Player => ({
  id: r.id,
  name: r.name,
  stats: cleanStats(r.stats),
  gk: r.gk,
  primaryPos: r.primary_pos,
  secondaryPos: r.secondary_pos,
  foot: r.foot,
  canGk: r.can_gk,
  playstyle: r.playstyle,
  ...(r.sample ? { sample: true } : {}),
});
