"use client";

import { useEffect, useRef, useState } from "react";
import { TEAM_NAMES } from "@/components/balance-meter";
import { Bookings, Scorers } from "@/components/referee-bits";
import { summarise } from "@/lib/domain/referee";
import { MAX_GOALS, scoreOf, validScore, winner } from "@/lib/domain/result";
import type { Match, Player, Score, Side } from "@/lib/domain/types";
import { actions, canEnd, useStore } from "@/lib/store";

const SIDES = ["a", "b"] as const;

/** "Yellow bibs win by 2", "A draw". */
function verdict(score: Score): string {
  const side = winner(score);
  if (!side) return score.a === 0 ? "A goalless draw" : "A draw";
  return `${TEAM_NAMES[side]} win by ${Math.abs(score.a - score.b)}`;
}

/**
 * Ends the match with a final score, or corrects the score of one that has ended. For the
 * referee and the host. Mounted only while open.
 */
export function ScoreForm({ match, onDone }: { match: Match; onDone: () => void }) {
  const ended = match.status === "completed";
  const refereeing = useStore().userId === match.refereeId;
  const recorded = summarise(match.events).score;
  const start = scoreOf(match);
  // Only what has been changed by hand: an untouched side follows the goals as they're recorded.
  const [typed, setTyped] = useState<Partial<Record<Side, string>>>({});
  const [refused, setRefused] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const text = (side: Side) => typed[side] ?? String(start[side]);
  const goals = (side: Side) => (text(side) === "" ? NaN : Number(text(side)));
  const score: Score = { a: goals("a"), b: goals("b") };
  const valid = validScore(score, recorded);
  const anyRecorded = recorded.a + recorded.b > 0;

  const set = (side: Side, value: string) => {
    setTyped((t) => ({ ...t, [side]: value }));
    setRefused(false);
  };
  const step = (side: Side, by: number) => {
    const from = Number.isNaN(score[side]) ? recorded[side] : score[side];
    set(side, String(Math.min(MAX_GOALS, Math.max(recorded[side], from + by))));
  };

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return setRefused(true);
    actions.finish(match.id, score);
    onDone();
  }

  return (
    <form onSubmit={save} noValidate aria-labelledby="score-heading">
      <h3 id="score-heading" ref={heading} tabIndex={-1} className="text-xl outline-none">
        Final score
      </h3>
      <p className="mt-1 text-sm text-chalk-dim">
        {ended
          ? "The new score replaces the old one for everyone."
          : "This ends the match for everyone: the clock stops, and the goals and cards are fixed. You can reopen it later."}
      </p>

      <div className="mt-4 grid max-w-md grid-cols-2 gap-3">
        {SIDES.map((side) => (
          <div
            key={side}
            role="group"
            aria-label={TEAM_NAMES[side]}
            className={`rounded-2xl border border-t-4 border-white/10 bg-white/[0.03] p-3 text-center ${
              side === "a" ? "border-t-bib-a" : "border-t-bib-b"
            }`}
          >
            <label htmlFor={`score-${side}`} className="text-sm font-semibold">
              {TEAM_NAMES[side]}
            </label>
            <input
              id={`score-${side}`}
              className="block w-full bg-transparent text-center font-display text-6xl font-bold tabular-nums"
              inputMode="numeric"
              autoComplete="off"
              maxLength={2}
              value={text(side)}
              aria-invalid={refused && !valid}
              aria-describedby="score-note"
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => set(side, e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, ""))}
            />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn btn-line px-0 text-xl"
                onClick={() => step(side, -1)}
                disabled={score[side] <= recorded[side]}
                aria-label={`One goal fewer for ${TEAM_NAMES[side]}`}
              >
                −
              </button>
              <button
                type="button"
                className="btn btn-line px-0 text-xl"
                onClick={() => step(side, 1)}
                disabled={score[side] >= MAX_GOALS}
                aria-label={`One more goal for ${TEAM_NAMES[side]}`}
              >
                +
              </button>
            </div>
          </div>
        ))}
      </div>

      <div id="score-note" aria-live="polite" className="mt-3">
        {refused && !valid ? (
          <p className="text-sm text-warn">
            {Number.isNaN(score.a) || Number.isNaN(score.b)
              ? "Enter a score for both sides."
              : `The goals recorded make it ${recorded.a}–${recorded.b}, so the score can't be lower than that. ${
                  ended
                    ? "To take a goal off, reopen the match first."
                    : refereeing
                      ? "To take a goal off, remove it from the match events."
                      : "Only the referee can take a goal off."
                }`}
          </p>
        ) : (
          <p className="font-display text-lg font-semibold">{valid ? verdict(score) : ""}</p>
        )}
        {anyRecorded ? (
          <p className="field-hint">
            Goals recorded: {recorded.a}–{recorded.b}. Add any that were missed.
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        <button type="submit" className="btn">
          {ended ? "Save score" : "Save and end match"}
        </button>
        <button type="button" className="btn btn-line" onClick={onDone}>
          {ended ? "Cancel" : "Not yet"}
        </button>
      </div>
    </form>
  );
}

/** The result, once the match has ended: the score, who scored, and the way to put a mistake right. */
export function ResultBoard({
  match,
  players,
  userId,
}: {
  match: Match;
  players: Record<string, Player>;
  userId: string | null;
}) {
  const [editing, setEditing] = useState(false);
  if (!match.result) return null;
  const score = match.result;
  const won = winner(score);
  const name = (id: string) => players[id]?.name ?? "A player";
  const referee = match.refereeId ? players[match.refereeId] : null;

  return (
    <section className="stage mt-8 px-5 py-8 sm:px-8 sm:py-10" aria-labelledby="result-heading">
      <h2 id="result-heading" className="text-center font-sans text-sm font-semibold tracking-normal text-chalk-dim">
        Full time
      </h2>
      <p className="sr-only">
        {TEAM_NAMES.a} {score.a}, {TEAM_NAMES.b} {score.b}
      </p>
      <div className="result-board mt-5" aria-hidden>
        {SIDES.map((side) => (
          // Keyed by the score, so a corrected number flips over again.
          <span key={`${side}${score[side]}`} className={`result-tile result-tile-${side}`} data-lost={won !== null && won !== side}>
            {score[side]}
          </span>
        ))}
      </div>
      <p className="mt-6 text-balance text-center font-display text-2xl font-bold sm:text-3xl">{verdict(score)}</p>

      <div className="mx-auto mt-6 grid max-w-xl grid-cols-2 gap-6">
        {SIDES.map((side) => (
          <div key={side} className={side === "a" ? "text-right" : ""}>
            <Scorers match={match} side={side} name={name} />
          </div>
        ))}
      </div>
      <Bookings match={match} name={name} className="mt-6 justify-center" />

      {referee || canEnd(match, userId) ? (
        <div className="chalk-rule mt-8 pt-5">
          {editing ? (
            <ScoreForm match={match} onDone={() => setEditing(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-40 flex-1 text-sm text-chalk-dim">
                {referee ? (referee.id === userId ? "You refereed." : `${referee.name} refereed.`) : ""}
              </p>
              {canEnd(match, userId) ? (
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="btn btn-line btn-sm" onClick={() => setEditing(true)}>
                    Change score
                  </button>
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    onClick={() => {
                      if (window.confirm("Reopen this match? The final score is cleared until someone ends it again. Goals and cards stay.")) {
                        actions.reopen(match.id);
                      }
                    }}
                  >
                    Reopen match
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
