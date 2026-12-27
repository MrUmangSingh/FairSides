"use client";

import { useEffect, useRef } from "react";
import { goalsOnOldSide, summarise, withScorers } from "@/lib/domain/referee";
import type { Match, Player } from "@/lib/domain/types";
import { formatList } from "@/lib/format";
import { actions } from "@/lib/store";

/**
 * Asked when the host locks teams in which someone who has scored is now on the other side.
 * Only the host knows whether they switched during the match (the goals stay) or the teams
 * were wrong when the goals were recorded (the goals move).
 */
export function GoalsChoice({ match, players, onDone }: { match: Match; players: Record<string, Player>; onDone: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const teams = match.teams;
  if (!teams) return null;

  const scorers = [...new Set(goalsOnOldSide(match.events, teams).map((e) => e.playerId!))];
  const now = summarise(match.events).score;
  const moved = summarise(withScorers(match.events, teams)).score;
  const unnamed = match.events.some((e) => e.kind === "goal" && !e.playerId);
  const lock = (moveGoals: boolean) => {
    actions.lock(match.id, moveGoals);
    onDone();
  };

  return (
    <div role="group" aria-labelledby="goals-heading">
      <h3 id="goals-heading" ref={heading} tabIndex={-1} className="text-xl outline-none">
        What about the goals so far?
      </h3>
      <p className="mt-2 max-w-2xl text-sm text-chalk-dim">
        {formatList(scorers.map((id) => players[id]?.name ?? "A player"))} scored before you changed the teams, and{" "}
        {scorers.length === 1 ? "is" : "are"} now on the other side.
      </p>
      <div className="mt-4 grid max-w-2xl gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <button type="button" className="btn w-full" onClick={() => lock(false)}>
            Keep it {now.a}–{now.b}
          </button>
          <p className="field-hint">They switched during the match, so their goals still count for the side they were on.</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <button type="button" className="btn btn-line w-full" onClick={() => lock(true)}>
            Move the goals, {moved.a}–{moved.b}
          </button>
          <p className="field-hint">
            The teams were wrong when they scored, so their goals move with them.
            {unnamed ? " Goals with no scorer named stay where they are." : ""}
          </p>
        </div>
      </div>
      <button
        type="button"
        className="mt-4 text-sm text-chalk-dim underline underline-offset-4 hover:text-chalk"
        onClick={onDone}
      >
        Don&apos;t lock yet
      </button>
    </div>
  );
}
