"use client";

import { bringIntoView } from "@/components/smooth-scroll";
import { MATCH_LENGTHS } from "@/lib/domain/schedule";
import { MAX_SIDE, MIN_SIDE } from "@/lib/domain/squad";

/** For the input an error is about: marks it, and ties it to the message `Field` shows. */
export const invalid = (id: string, error?: string) =>
  error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};

/**
 * Takes the person to the first field with an error, which can be far above the button they
 * pressed. Call it after setting the errors; it waits for them to be on the page.
 */
export function goToFirstError(form: HTMLFormElement) {
  requestAnimationFrame(() => {
    const field = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!field) return;
    field.focus({ preventScroll: true });
    bringIntoView(field);
  });
}

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-2 text-sm text-warn" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function LengthSelect({
  id,
  value,
  onChange,
  className = "",
}: {
  id?: string;
  value: number;
  onChange: (minutes: number) => void;
  className?: string;
}) {
  return (
    <select id={id} className={`input ${className}`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {MATCH_LENGTHS.map((n) => (
        <option key={n} value={n}>
          {n} minutes
        </option>
      ))}
    </select>
  );
}

/** The − 6v6 + control for players per side. */
export function SideStepper({
  value,
  onChange,
  disabled = false,
  labelId,
}: {
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  labelId: string;
}) {
  return (
    <div className="flex items-center gap-5">
      <button
        type="button"
        className="btn btn-line size-11 px-0 text-xl"
        onClick={() => onChange(Math.max(MIN_SIDE, value - 1))}
        disabled={disabled || value <= MIN_SIDE}
        aria-label="One fewer player per side"
      >
        −
      </button>
      <output
        className={`min-w-28 text-center font-display text-4xl font-bold tabular-nums ${disabled ? "text-chalk-dim" : ""}`}
        aria-labelledby={labelId}
        aria-live="polite"
      >
        {value}v{value}
      </output>
      <button
        type="button"
        className="btn btn-line size-11 px-0 text-xl"
        onClick={() => onChange(Math.min(MAX_SIDE, value + 1))}
        disabled={disabled || value >= MAX_SIDE}
        aria-label="One more player per side"
      >
        +
      </button>
    </div>
  );
}

/** "12 on the pitch and 2 subs. Anyone after that joins the waitlist." */
export function placesHint(perSide: number, max: number | null): string | undefined {
  if (max === null) return undefined;
  const subs = max - perSide * 2;
  if (subs > 0) {
    return `${perSide * 2} on the pitch and ${subs} ${subs === 1 ? "sub" : "subs"}. Anyone after that joins the waitlist.`;
  }
  return subs === 0 ? "No subs. Anyone after that joins the waitlist." : undefined;
}
