"use client";

import { PageLoader } from "@/components/page-loader";
import { useRouter } from "next/navigation";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Field, LengthSelect, SideStepper, goToFirstError, invalid, placesHint } from "@/components/form-bits";
import { NeedsProfile } from "@/components/needs-profile";
import { markCreated } from "@/components/share-match";
import { feeProblem, placesProblem, tidyNumber, wholeNumber } from "@/lib/domain/numbers";
import { inThePast } from "@/lib/domain/schedule";
import { MAX_PLACES } from "@/lib/domain/squad";
import { ODD_MODES, type OddMode } from "@/lib/domain/types";
import { actions, useHydrated, useStore } from "@/lib/store";

export function NewMatchScreen() {
  const hydrated = useHydrated();
  const { userId } = useStore();
  const [draft, setDraft] = useState(0);
  const startOver = useCallback(() => setDraft((n) => n + 1), []);

  if (!hydrated) return <PageLoader label="Getting ready" />;
  if (!userId) return <NeedsProfile action="host a match" />;
  return <NewMatchForm key={draft} onUsed={startOver} />;
}

/** One form makes one match. `onUsed` is called once it has, and the page has been left. */
function NewMatchForm({ onUsed }: { onUsed: () => void }) {
  const router = useRouter();
  // Next.js keeps this page and its state when you leave it. That's right for a half-filled form,
  // but coming back to one already used would invite a duplicate, so then it asks for a new one.
  const used = useRef(false);
  useLayoutEffect(
    () => () => {
      if (used.current) onUsed();
    },
    [onUsed],
  );

  const [title, setTitle] = useState("");
  const [venue, setVenue] = useState("");
  const [datetime, setDatetime] = useState("");
  const [perSide, setPerSide] = useState(6);
  // Subs default to two; the host can change the total freely.
  const [maxTyped, setMaxTyped] = useState<string | null>(null);
  const [minutes, setMinutes] = useState(60);
  const [fee, setFee] = useState("0");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [oddMode, setOddMode] = useState<OddMode>("sub");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const max = maxTyped ?? String(perSide * 2 + 2);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // A second press while the match page is still opening.
    if (used.current) return;
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = "Give the match a name your group will recognise.";
    if (!venue.trim()) next.venue = "Enter where you're playing.";
    if (!datetime) next.datetime = "Pick a date and kick-off time.";
    else if (inThePast(datetime, Date.now())) next.datetime = "That time has already passed. Pick one in the future.";
    const maxPlayers = wholeNumber(max);
    const feeEach = wholeNumber(fee);
    const badMax = placesProblem(max, perSide);
    const badFee = feeProblem(fee);
    if (badMax) next.max = badMax;
    if (badFee) next.fee = badFee;
    setErrors(next);
    if (Object.keys(next).length > 0 || maxPlayers === null || feeEach === null) return goToFirstError(e.currentTarget);

    const id = actions.createMatch({
      title: title.trim(),
      venue: venue.trim(),
      datetime,
      perSide,
      maxPlayers,
      minPlayers: perSide * 2,
      minutes,
      fee: feeEach,
      visibility,
      oddMode,
    });
    used.current = true;
    markCreated(id);
    router.push(`/matches/${id}`);
  }

  return (
    <div className="mx-auto max-w-2xl px-5 py-8">
      <h1 className="text-3xl sm:text-4xl">Create a match</h1>
      <p className="mt-4 text-chalk-dim">You join as the first player and run the teams as host.</p>

      <form onSubmit={submit} className="mt-10 space-y-8" noValidate>
        <Field id="title" label="Match name" error={errors.title}>
          <input
            id="title"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Thursday night football"
            maxLength={80}
            {...invalid("title", errors.title)}
          />
        </Field>

        <div className="grid gap-8 sm:grid-cols-2">
          <Field id="venue" label="Venue" error={errors.venue}>
            <input
              id="venue"
              className="input"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Turf or ground name"
              maxLength={80}
              {...invalid("venue", errors.venue)}
            />
          </Field>
          <Field id="datetime" label="Date and kick-off" error={errors.datetime}>
            <input
              id="datetime"
              type="datetime-local"
              className="input"
              value={datetime}
              onChange={(e) => setDatetime(e.target.value)}
              {...invalid("datetime", errors.datetime)}
            />
          </Field>
        </div>

        <div className="chalk-rule grid gap-8 pt-8 sm:grid-cols-2">
          <div>
            <span className="field-label" id="side-label">
              Players per side
            </span>
            <SideStepper value={perSide} onChange={setPerSide} labelId="side-label" />
            <p className="field-hint">Any size from 3-a-side to 15-a-side. You can change it later.</p>
          </div>
          <Field id="minutes" label="Match length" hint="The referee's half-time and full-time whistles go by this.">
            <LengthSelect id="minutes" value={minutes} onChange={setMinutes} />
          </Field>
        </div>

        <div className="grid gap-8 sm:grid-cols-2">
          <Field
            id="max"
            label="Total places"
            error={errors.max}
            hint={placesHint(perSide, wholeNumber(max))}
          >
            <input
              id="max"
              type="number"
              inputMode="numeric"
              className="input"
              min={perSide * 2}
              max={MAX_PLACES}
              value={max}
              onChange={(e) => setMaxTyped(tidyNumber(e.target.value))}
              {...invalid("max", errors.max)}
            />
          </Field>
          <Field id="fee" label="Fee per player (₹)" error={errors.fee} hint="Leave at 0 if the game is free.">
            <input
              id="fee"
              type="number"
              inputMode="numeric"
              className="input"
              min={0}
              step={10}
              value={fee}
              onChange={(e) => setFee(tidyNumber(e.target.value))}
              {...invalid("fee", errors.fee)}
            />
          </Field>
        </div>

        <div>
          <span className="field-label" id="vis-label">
            Who can join
          </span>
          <div className="choice" role="radiogroup" aria-labelledby="vis-label">
            <label>
              <input type="radio" name="vis" checked={visibility === "public"} onChange={() => setVisibility("public")} />
              Anyone
            </label>
            <label>
              <input type="radio" name="vis" checked={visibility === "private"} onChange={() => setVisibility("private")} />
              Only people with the link
            </label>
          </div>
        </div>

        <div>
          <span className="field-label" id="odd-label">
            If the numbers are odd
          </span>
          <div className="choice" role="radiogroup" aria-labelledby="odd-label">
            {(Object.keys(ODD_MODES) as OddMode[]).map((mode) => (
              <label key={mode}>
                <input type="radio" name="odd" checked={oddMode === mode} onChange={() => setOddMode(mode)} />
                {ODD_MODES[mode].label}
              </label>
            ))}
          </div>
          <p className="field-hint">{ODD_MODES[oddMode].hint} You can change this later.</p>
        </div>

        <button type="submit" className="btn">
          Create match
        </button>
      </form>
    </div>
  );
}
