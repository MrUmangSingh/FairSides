"use client";

import { useSyncExternalStore } from "react";
import { cloudEnabled, supabase } from "./cloud";
import { DEFAULT_PREFS, cleanPrefs, weekOf, type Block, type DoneSession, type Session, type TrainingPrefs } from "./domain/training";

/**
 * A player's training setup and the sessions they've done. Kept apart from the main store
 * on purpose: if any of this fails to load, matches and profiles carry on as normal, and
 * the plan still works because it is made from the card.
 */
export interface Training {
  prefs: TrainingPrefs;
  done: DoneSession[];
  /** False until the first load has finished, one way or the other. */
  ready: boolean;
  /** The saved training couldn't be loaded, so nothing new can be saved on top of it. */
  offline: boolean;
  /** The last thing that failed to save, in plain words. */
  error: string | null;
}

const START: Training = { prefs: DEFAULT_PREFS, done: [], ready: false, offline: false, error: null };
const KEY = "fairsides:training";
/** Coming back to the page after this long asks the database again. */
const FRESH_MS = 30_000;
/** Enough for a few years of weeks in a row. */
const HISTORY = 600;

const players = new Map<string, Training>();
const listeners = new Set<() => void>();
const loadedAt = new Map<string, number>();
/** Goes up with every change, so a slow load can't put back what has changed since. */
let version = 0;
let saving = 0;

const get = (playerId: string) => players.get(playerId) ?? START;
function set(playerId: string, patch: Partial<Training>) {
  players.set(playerId, { ...get(playerId), ...patch });
  listeners.forEach((l) => l());
}

// ---------------------------------------------------------------- this browser

type Saved = Record<string, { prefs?: unknown; done?: unknown }>;

function readLocal(): Saved {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return all && typeof all === "object" && !Array.isArray(all) ? (all as Saved) : {};
  } catch {
    return {};
  }
}

const isDone = (d: unknown): d is DoneSession => {
  const s = d as Partial<DoneSession> | null;
  return typeof s?.week === "string" && typeof s.slot === "number" && typeof s.title === "string" && typeof s.minutes === "number" && Array.isArray(s.blocks);
};

function loadLocal(playerId: string) {
  const mine = readLocal()[playerId];
  set(playerId, { prefs: cleanPrefs(mine?.prefs), done: Array.isArray(mine?.done) ? mine.done.filter(isDone) : [], ready: true });
}

function saveLocal(playerId: string) {
  const { prefs, done } = get(playerId);
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readLocal(), [playerId]: { prefs, done } }));
  } catch {
    throw new Error("This browser is out of storage.");
  }
}

// ---------------------------------------------------------------- the account

interface SessionRow {
  week: string;
  slot: number;
  title: string;
  minutes: number;
  blocks: Block[];
  done_at: string;
}

async function loadCloud(playerId: string) {
  const at = version;
  loadedAt.set(playerId, Date.now());
  try {
    const [prefs, sessions] = await Promise.all([
      supabase().from("training_prefs").select("days, minutes, place, partner").eq("player_id", playerId).maybeSingle(),
      supabase()
        .from("training_sessions")
        .select("week, slot, title, minutes, blocks, done_at")
        .eq("player_id", playerId)
        .order("week", { ascending: false })
        .limit(HISTORY),
    ]);
    const failed = prefs.error ?? sessions.error;
    if (failed) throw new Error(failed.message);
    if (at !== version || saving) return void loadedAt.delete(playerId);
    const done = (sessions.data as SessionRow[]).map(({ done_at, ...s }): DoneSession => ({ ...s, at: Date.parse(done_at) }));
    set(playerId, { prefs: cleanPrefs(prefs.data), done, ready: true, offline: false });
  } catch {
    loadedAt.delete(playerId);
    // A refresh that fails leaves what is already on screen.
    if (!get(playerId).ready || get(playerId).offline) set(playerId, { ready: true, offline: true });
  }
}

/** One save at a time and in order, or two quick taps could land the wrong way round. */
let queue: Promise<unknown> = Promise.resolve();

/** Shows a change at once, saves it, and puts things back if that fails. */
function change(playerId: string, patch: Partial<Training>, undo: (now: Training) => Partial<Training>, save: () => PromiseLike<{ error: { message: string } | null }>) {
  version++;
  set(playerId, { ...patch, error: null });
  if (get(playerId).offline) return;
  saving++;
  queue = queue
    .then(async () => {
      if (!cloudEnabled) return saveLocal(playerId);
      const { error } = await save();
      if (error) throw new Error(error.message);
    })
    .catch(() => set(playerId, { ...undo(get(playerId)), error: "That didn't save. Check your connection and try again." }))
    .finally(() => saving--);
}

export const training = {
  setPrefs(playerId: string, prefs: TrainingPrefs) {
    const before = get(playerId).prefs;
    change(playerId, { prefs }, (now) => (now.prefs === prefs ? { prefs: before } : {}), () =>
      supabase().from("training_prefs").upsert({ player_id: playerId, ...prefs, updated_at: new Date().toISOString() }),
    );
  },

  markDone(playerId: string, week: string, session: Session) {
    const { slot, title, minutes, blocks } = session;
    const same = (d: DoneSession) => d.week === week && d.slot === slot;
    const { done } = get(playerId);
    if (done.some(same)) return;
    change(
      playerId,
      { done: [{ week, slot, title, minutes, blocks, at: Date.now() }, ...done] },
      (now) => ({ done: now.done.filter((d) => !same(d)) }),
      () =>
        supabase()
          .from("training_sessions")
          // Already done on another device is fine: it keeps the first one.
          .upsert({ player_id: playerId, week, slot, title, minutes, blocks }, { onConflict: "player_id,week,slot", ignoreDuplicates: true }),
    );
  },

  undoDone(playerId: string, week: string, slot: number) {
    const { done } = get(playerId);
    const gone = done.find((d) => d.week === week && d.slot === slot);
    if (!gone) return;
    change(playerId, { done: done.filter((d) => d !== gone) }, (now) => ({ done: [gone, ...now.done] }), () =>
      supabase().from("training_sessions").delete().eq("player_id", playerId).eq("week", week).eq("slot", slot),
    );
  },

  retry(playerId: string) {
    set(playerId, { ready: false, offline: false });
    void loadCloud(playerId);
  },
};

function subscribe(playerId: string | null, listener: () => void) {
  listeners.add(listener);
  if (playerId && cloudEnabled && Date.now() - (loadedAt.get(playerId) ?? 0) > FRESH_MS) void loadCloud(playerId);
  // The first load has to wait until here: reading storage while rendering would differ from the server's page.
  if (playerId && !cloudEnabled) loadLocal(playerId);
  const onStorage = (e: StorageEvent) => {
    if (playerId && !cloudEnabled && (e.key === KEY || e.key === null)) loadLocal(playerId);
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const subscribers = new Map<string | null, (l: () => void) => () => void>();
/** The same function for the same player every time, or React would subscribe again on each render. */
function subscriberFor(playerId: string | null) {
  let s = subscribers.get(playerId);
  if (!s) subscribers.set(playerId, (s = (l) => subscribe(playerId, l)));
  return s;
}

export function useTraining(playerId: string | null): Training {
  return useSyncExternalStore(
    subscriberFor(playerId),
    () => (playerId ? get(playerId) : START),
    () => START,
  );
}

const onReturn = (l: () => void) => {
  document.addEventListener("visibilitychange", l);
  return () => document.removeEventListener("visibilitychange", l);
};

/** This week's Monday, kept right when a tab is left open into a new week. Empty on the server. */
export const useWeek = () => useSyncExternalStore(onReturn, () => weekOf(new Date()), () => "");
