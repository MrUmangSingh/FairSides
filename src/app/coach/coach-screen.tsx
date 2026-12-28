"use client";

import { useRef, useState } from "react";
import { CoachChat } from "@/components/coach-chat";
import { DrillStage } from "@/components/drill-stage";
import { NeedsProfile } from "@/components/needs-profile";
import { PageLoader } from "@/components/page-loader";
import { bringIntoView } from "@/components/smooth-scroll";
import { FOCUS_LABELS, PLACES, drillById, type Drill, type Place } from "@/lib/domain/drills";
import {
  DAYS,
  SESSION_MINUTES,
  priorities,
  streak,
  versionFor,
  weeklyPlan,
  withProgress,
  type FocusPick,
  type TrainingPrefs,
} from "@/lib/domain/training";
import type { Player } from "@/lib/domain/types";
import { useHydrated, useStore } from "@/lib/store";
import { training, useTraining, useWeek } from "@/lib/training-store";
import { hasWebGL } from "@/lib/webgl";

const KINDS = { warmup: "Warm-up", strength: "Strength", cooldown: "Cool-down" } as const;
const purpose = (d: Drill) => (d.kind === "skill" ? d.trains.map((f) => FOCUS_LABELS[f]).join(" and ") : KINDS[d.kind]);

export function CoachScreen({ chat }: { chat: boolean }) {
  const hydrated = useHydrated();
  const { userId, players } = useStore();
  const me = userId ? players[userId] : null;
  if (!hydrated) return <PageLoader label="Loading your plan" />;
  if (!me) return <NeedsProfile action="get a training plan" />;
  return <Coach key={me.id} me={me} chat={chat} />;
}

function Coach({ me, chat }: { me: Player; chat: boolean }) {
  const { prefs, done, ready, offline, error } = useTraining(me.id);
  const week = useWeek();
  const [slot, setSlot] = useState<number | null>(null);
  // The stage opens on the session's first real drill; the warm-up is a tap away.
  const [step, setStep] = useState(1);
  /** A drill the coach mentioned, shown in place of the session's own. */
  const [asked, setAsked] = useState<Drill | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [webgl] = useState(hasWebGL);

  if (!ready) return <PageLoader label="Loading your plan" />;

  const focus = priorities(me);
  const sessions = withProgress(weeklyPlan(me, prefs, week), done, week);
  const session = sessions.find((s) => s.slot === slot) ?? sessions.find((s) => !s.done) ?? sessions[0];
  const block = Math.min(step, session.blocks.length - 1);
  const drill = asked ?? drillById(session.blocks[block].id)!;
  const finished = sessions.filter((s) => s.done).length;
  const weeks = streak(done, week);

  const open = (nextSlot: number, nextStep: number) => {
    setAsked(null);
    setSlot(nextSlot);
    setStep(nextStep);
    if (stage.current) bringIntoView(stage.current);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-10 sm:px-5 lg:pt-14">
      <h1 className="max-w-[18ch] text-[clamp(2.2rem,5.4vw,4.25rem)]">This week, work on your {FOCUS_LABELS[focus[0].focus].toLowerCase()}.</h1>
      <Priorities focus={focus} />

      <div className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="text-sm text-chalk-dim" role="status">
          <span className="font-semibold text-chalk">
            {finished} of {sessions.length}
          </span>{" "}
          {sessions.length === 1 ? "session" : "sessions"} done this week
          {weeks > 1 ? (
            <>
              , <span className="font-semibold text-glow">{weeks} weeks in a row</span>
            </>
          ) : null}
        </p>
        <button type="button" className="btn btn-line btn-sm" aria-expanded={settingUp} aria-controls="training-setup" onClick={() => setSettingUp((s) => !s)}>
          {settingUp ? "Close setup" : "Change training setup"}
        </button>
      </div>
      {settingUp ? <Setup prefs={prefs} onChange={(p) => training.setPrefs(me.id, p)} /> : null}

      {offline ? (
        <div role="alert" className="panel mt-4 flex flex-wrap items-center gap-3 border-warn/40 p-4 text-sm">
          <p className="min-w-0 flex-1">
            <strong className="text-warn">Your saved training couldn&apos;t be loaded.</strong> The plan below still works, but sessions can&apos;t be marked done.
          </p>
          <button type="button" className="btn btn-line btn-sm" onClick={() => training.retry(me.id)}>
            Try again
          </button>
        </div>
      ) : null}

      <div className="session-tabs thin-scroll mt-4" role="group" aria-label="This week's sessions">
        {sessions.map((s) => (
          <button key={s.slot} type="button" className="session-tab" aria-pressed={s === session} data-done={s.done} onClick={() => open(s.slot, 1)}>
            <span className="text-xs text-chalk-dim">
              Session {s.slot + 1}
              {s.done ? ", done" : ""}
            </span>
            <span className="font-display text-lg font-extrabold leading-tight">{s.title}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <div ref={stage}>
            <DrillStage drill={drill} webgl={webgl}>
              {asked ? (
                <div className="absolute left-3 top-3 flex gap-2 sm:left-4 sm:top-4">
                  <button
                    type="button"
                    className="btn btn-line btn-sm"
                    onClick={() => {
                      setAsked(null);
                      const el = document.getElementById("ask");
                      if (el) bringIntoView(el);
                    }}
                  >
                    Back to the chat
                  </button>
                </div>
              ) : null}
            </DrillStage>
          </div>
          <DrillNotes me={me} drill={drill} steps={webgl && Boolean(drill.scene)} />
        </div>

        <div className="panel p-2">
          <ol className="run-order">
            {session.blocks.map((b, i) => {
              const d = drillById(b.id)!;
              return (
                <li key={`${b.id}-${i}`}>
                  <button type="button" aria-pressed={!asked && i === block} onClick={() => open(session.slot, i)}>
                    <span className="run-order-time">
                      {b.minutes}
                      <span className="text-xs font-medium text-chalk-dim"> min</span>
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold leading-snug">{d.name}</span>
                      <span className="block text-xs text-chalk-dim">{purpose(d)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="p-2 pt-3">
            {session.done ? (
              <div className="session-done">
                <svg viewBox="0 0 16 16" className="size-5 text-glow" aria-hidden>
                  <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="flex-1 font-semibold">Session done</span>
                <button type="button" className="btn btn-line btn-sm" onClick={() => training.undoDone(me.id, week, session.slot)}>
                  Undo
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn w-full"
                disabled={offline}
                onClick={() => {
                  // Stay on this session: the default would jump to the next one.
                  setSlot(session.slot);
                  training.markDone(me.id, week, session);
                }}
              >
                Mark session done
              </button>
            )}
            {error ? (
              <p role="alert" className="mt-3 text-sm text-warn">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {chat ? (
        <div className="mt-20">
          <CoachChat
            playerId={me.id}
            week={week}
            suggestions={[
              `How do I improve my ${FOCUS_LABELS[focus[0].focus].toLowerCase()} fastest?`,
              "I only have 15 minutes today. What should I do?",
              "How should I warm up before a match?",
              "What should I eat on match day?",
            ]}
            onDrill={(d) => {
              setAsked(d);
              if (stage.current) bringIntoView(stage.current);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

/** The three things worth training most, each with its rating and what ten points more would do. */
function Priorities({ focus }: { focus: FocusPick[] }) {
  return (
    <ul className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-3">
      {focus.map((f) => (
        <li key={f.focus}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">{FOCUS_LABELS[f.focus]}</span>
            <span className="font-display text-xl font-extrabold tabular-nums">{f.rating}</span>
          </div>
          <div aria-hidden className="focus-bar" style={{ ["--now" as string]: `${f.rating}%`, ["--next" as string]: `${Math.min(99, f.rating + 10)}%` }} />
          <p className="mt-2.5 text-sm text-chalk-dim">{f.why}.</p>
        </li>
      ))}
    </ul>
  );
}

/** `steps` is false when they are already on the stage, in place of a demo. */
function DrillNotes({ me, drill, steps }: { me: Player; drill: Drill; steps: boolean }) {
  const suggested = versionFor(me, drill);
  return (
    <div className="mt-5 grid gap-x-10 gap-y-6 px-1 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div>
        <p className="font-semibold">{drill.reps}</p>
        {steps ? (
          <ol className="mt-3 grid list-decimal gap-2 pl-5 marker:text-chalk-dim">
            {drill.steps.map((s) => (
              <li key={s} className="pl-1.5">
                {s}
              </li>
            ))}
          </ol>
        ) : null}
        <p className="drill-tip">{drill.tip}</p>
      </div>
      <dl className="grid content-start gap-4 text-sm">
        <div>
          <dt className="font-semibold">What you need</dt>
          <dd className="text-chalk-dim">{drill.kit === "None" ? "Nothing" : drill.kit}</dd>
        </div>
        {(["easier", "harder"] as const).map((v) => (
          <div key={v}>
            <dt className="font-semibold">
              {v === "easier" ? "Make it easier" : "Make it harder"}
              {suggested === v ? <span className="ml-2 font-medium text-glow">Start here</span> : null}
            </dt>
            <dd className="text-chalk-dim">{drill[v]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Setup({ prefs, onChange }: { prefs: TrainingPrefs; onChange: (p: TrainingPrefs) => void }) {
  const choice = <T extends string | number | boolean>(label: string, name: string, options: readonly (readonly [T, string])[], value: T, set: (v: T) => void) => (
    <fieldset>
      <legend className="field-label">{label}</legend>
      <div className="choice">
        {options.map(([v, text]) => (
          <label key={String(v)}>
            <input type="radio" name={name} checked={v === value} onChange={() => set(v)} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div id="training-setup" className="panel mt-4 grid gap-6 p-5 md:grid-cols-2">
      {choice("Sessions a week", "days", DAYS.map((d) => [d as number, String(d)] as const), prefs.days, (days) => onChange({ ...prefs, days }))}
      {choice("Time for each session", "minutes", SESSION_MINUTES.map((m) => [m, `${m} min`] as const), prefs.minutes, (minutes) => onChange({ ...prefs, minutes }))}
      {choice("Where you train", "place", Object.entries(PLACES) as [Place, string][], prefs.place, (place) => onChange({ ...prefs, place }))}
      {choice("Who with", "partner", [[false, "On my own"], [true, "With a friend"]] as const, prefs.partner, (partner) => onChange({ ...prefs, partner }))}
      <p className="field-hint mt-0 md:col-span-2">Your sessions change as you choose. Ones you&apos;ve already done this week stay as they were.</p>
    </div>
  );
}
