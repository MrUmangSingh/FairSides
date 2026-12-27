"use client";

import { PageLoader } from "@/components/page-loader";
import Link from "next/link";
import { useState } from "react";
import { TEAM_NAMES } from "@/components/balance-meter";
import { useNow } from "@/components/referee-bits";
import { matchOver } from "@/lib/domain/schedule";
import type { Match } from "@/lib/domain/types";
import { formatFee, formatWhen } from "@/lib/format";
import { isIn, joinedOf, useHydrated, useStore, waitlistOf } from "@/lib/store";

// Every filter but "past" is about matches still to come.
type Filter = "upcoming" | "mine" | "small" | "large" | "past";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "upcoming", label: "Upcoming" },
  { id: "mine", label: "My matches" },
  { id: "small", label: "Up to 6-a-side" },
  { id: "large", label: "7-a-side and up" },
  { id: "past", label: "Past" },
];

const EMPTY: Record<Filter, [title: string, hint: string]> = {
  upcoming: [
    "No upcoming matches",
    "Create one — pick a venue, a time and a team size, then share it with your group.",
  ],
  mine: ["You're not in any upcoming matches", "Join one, or create a match of your own."],
  small: ["No matches fit this filter", "Try a different filter, or create a match of your own."],
  large: ["No matches fit this filter", "Try a different filter, or create a match of your own."],
  past: ["No past matches yet", "Matches move here once they've been played."],
};

export function MatchesScreen() {
  const hydrated = useHydrated();
  const [filter, setFilter] = useState<Filter>("upcoming");

  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl sm:text-4xl">Matches</h1>
        <Link href="/matches/new" className="btn">
          Create a match
        </Link>
      </div>

      <div className="choice mt-8" role="radiogroup" aria-label="Filter matches">
        {FILTERS.map((f) => (
          <label key={f.id}>
            <input type="radio" name="filter" checked={filter === f.id} onChange={() => setFilter(f.id)} />
            {f.label}
          </label>
        ))}
      </div>

      {!hydrated ? (
        <div className="mt-8">
          <PageLoader label="Loading matches" compact />
        </div>
      ) : (
        <MatchList filter={filter} />
      )}
    </div>
  );
}

/** Its own component so the clock is only read in the browser, once the matches have loaded. */
function MatchList({ filter }: { filter: Filter }) {
  const { userId, matches } = useStore();
  const now = useNow(true, 60_000);
  const past = filter === "past";

  const visible = matches
    .filter((m) => matchOver(m, now) === past)
    // A cancelled match stays until its time has passed, for the people who were in it: that's how they find out.
    .filter((m) => m.status !== "cancelled" || (!past && isIn(m, userId)))
    // Private matches only show to people already in them; others need the link.
    .filter((m) => m.visibility === "public" || isIn(m, userId))
    .filter((m) => {
      if (filter === "mine") return isIn(m, userId);
      if (filter === "small") return m.perSide <= 6;
      if (filter === "large") return m.perSide >= 7;
      return true;
    })
    // The next match first; among past ones, the latest first.
    .toSorted((x, y) => x.datetime.localeCompare(y.datetime) * (past ? -1 : 1));

  if (visible.length === 0) {
    const [title, hint] = EMPTY[filter];
    return (
      <div className="chalk-rule mt-8 pt-8">
        <p className="font-display text-2xl font-semibold">{title}</p>
        <p className="mt-2 max-w-md text-chalk-dim">{hint}</p>
      </div>
    );
  }
  return (
    <ul className="mt-8">
      {visible.map((m) => (
        <MatchRow key={m.id} match={m} userId={userId} past={past} />
      ))}
    </ul>
  );
}

function MatchRow({ match: m, userId, past }: { match: Match; userId: string | null; past: boolean }) {
  const joined = joinedOf(m).length;
  const waiting = waitlistOf(m).length;
  const mine = m.participants.find((p) => p.userId === userId);
  const refereeing = userId !== null && m.refereeId === userId;
  const cancelled = m.status === "cancelled";
  const state = past
    ? m.result
      ? "Full time"
      : "Played"
    : m.status === "locked"
      ? "Teams locked"
      : joined >= m.maxPlayers
        ? waiting > 0
          ? `Full, ${waiting} waiting`
          : "Full"
        : `${m.maxPlayers - joined} ${m.maxPlayers - joined === 1 ? "place" : "places"} left`;

  return (
    <li className="chalk-rule">
      <Link
        href={`/matches/${m.id}`}
        className="grid gap-x-6 gap-y-1 py-5 hover:bg-chalk/5 sm:grid-cols-[8rem_1fr_auto] sm:items-center sm:px-3"
      >
        <span className="font-display text-3xl font-bold leading-none">
          {m.perSide}v{m.perSide}
        </span>
        <span>
          <span className="block text-lg font-semibold">{m.title}</span>
          <span className="block text-sm text-chalk-dim">
            {formatWhen(m.datetime)} at {m.venue}. {formatFee(m.fee)}.
          </span>
        </span>
        <span className="text-sm sm:text-right">
          {m.result ? (
            <>
              <span className="sr-only">
                Final score: {TEAM_NAMES.a} {m.result.a}, {TEAM_NAMES.b} {m.result.b}
              </span>
              <span
                aria-hidden
                className="flex items-center gap-2.5 font-display text-2xl font-bold tabular-nums sm:justify-end"
              >
                <span className="size-3 rounded-full bg-bib-a" />
                {m.result.a}
                <span className="text-chalk-dim">–</span>
                {m.result.b}
                <span className="size-3 rounded-full bg-bib-b" />
              </span>
            </>
          ) : cancelled ? (
            <span className="block font-semibold text-warn">Cancelled</span>
          ) : (
            <span className="block font-semibold tabular-nums">
              {joined} of {m.maxPlayers} joined
            </span>
          )}
          <span className="block text-chalk-dim">
            {cancelled
              ? m.hostId === userId
                ? "By you"
                : "By the host"
              : past
                ? state
                : refereeing
                  ? "You're refereeing"
                  : mine
                    ? mine.status === "joined"
                      ? "You're in"
                      : "You're on the waitlist"
                    : state}
          </span>
        </span>
      </Link>
    </li>
  );
}
