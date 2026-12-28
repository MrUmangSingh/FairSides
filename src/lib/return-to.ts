"use client";

import { useSyncExternalStore } from "react";

/**
 * Where to go back to once someone has a profile. A player who opens a match link or
 * the coach has to stop and sign in or make a card first; this remembers the page for them.
 * It's kept in storage, not the URL, because signing in leaves the site (Google) or
 * comes back in another tab (the email link).
 */
const KEY = "fairsides:return-to";
const MAX_AGE = 60 * 60 * 1000;

/** Matches, the create form and the coach send people off to make a profile. */
const WORTH_RETURNING = /^\/(coach|matches\/[\w-]+(\/referee)?)$/;

/** Call when leaving `path` to make a profile. Any other page forgets the last one. */
export function rememberReturn(path: string) {
  try {
    if (WORTH_RETURNING.test(path)) localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch {}
}

export function forgetReturn() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

function load(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { path?: unknown; at?: unknown } | null;
    if (typeof saved?.path !== "string" || typeof saved.at !== "number") return null;
    return WORTH_RETURNING.test(saved.path) && Date.now() - saved.at < MAX_AGE ? saved.path : null;
  } catch {
    return null;
  }
}

const never = () => () => {};

/** The page to go back to, or null. */
export const useReturnTo = () => useSyncExternalStore(never, load, () => null);
