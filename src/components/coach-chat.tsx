"use client";

import { useEffect, useId, useRef, useState } from "react";
import { supabase } from "@/lib/cloud";
import { MAX_MESSAGE, readReply, type ChatMessage } from "@/lib/coach-prompt";
import type { Drill } from "@/lib/domain/drills";
import { Spinner } from "./page-loader";

const keyFor = (playerId: string) => `fairsides:coach:${playerId}`;

/** The conversation lasts as long as the tab. It is never saved to the account. */
function load(playerId: string): ChatMessage[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(keyFor(playerId)) ?? "[]");
    return Array.isArray(saved) ? saved.filter((m): m is ChatMessage => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string") : [];
  } catch {
    return [];
  }
}
function keep(playerId: string, messages: ChatMessage[]) {
  try {
    sessionStorage.setItem(keyFor(playerId), JSON.stringify(messages));
  } catch {}
}

const OFFLINE = "The coach couldn't be reached. Check your connection.";
const DROPPED = "The connection dropped partway.";

/** What went wrong, and whether sending the same message again could help. */
class CoachError extends Error {
  constructor(message: string, readonly again = true) {
    super(message);
  }
}

interface Line {
  t?: string;
  left?: number;
  done?: boolean;
  error?: string;
}

/** Sends the conversation and hands back the reply as it arrives. Throws a CoachError when it can't. */
async function ask(messages: ChatMessage[], week: string, signal: AbortSignal, onLine: (l: Line) => void) {
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new CoachError("Sign in to talk to the coach.", false);
  let res: Response;
  try {
    res = await fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      // The server keeps only the recent part anyway.
      body: JSON.stringify({ messages: messages.slice(-12), week }),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new CoachError(OFFLINE);
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string; final?: boolean } | null;
    throw new CoachError(body?.error ?? "The coach couldn't answer.", !body?.final);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  let ended = false;
  for (;;) {
    const { value, done } = await reader.read().catch((e) => {
      if (signal.aborted) throw e;
      throw new CoachError(DROPPED);
    });
    if (done) break;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    for (const raw of lines) {
      if (!raw) continue;
      const line = JSON.parse(raw) as Line;
      if (line.error) throw new CoachError(line.error);
      if (line.done) ended = true;
      onLine(line);
    }
  }
  if (!ended) throw new CoachError(DROPPED);
}

function Reply({ text, onDrill }: { text: string; onDrill: (d: Drill) => void }) {
  return readReply(text).map((block, i) => {
    const lines = block.lines.map((parts, j) => {
      const inner = parts.map((p, k) =>
        "text" in p ? (
          p.text
        ) : (
          <button key={k} type="button" className="drill-chip" onClick={() => onDrill(p.drill)} aria-label={`Show ${p.drill.name} in 3D`}>
            <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden>
              <path d="M2 1.2v7.6L8.6 5z" fill="currentColor" />
            </svg>
            {p.drill.name}
          </button>
        ),
      );
      return block.kind === "p" ? <p key={j}>{inner}</p> : <li key={j}>{inner}</li>;
    });
    if (block.kind === "p") return <div key={i}>{lines}</div>;
    return block.kind === "ul" ? <ul key={i}>{lines}</ul> : <ol key={i}>{lines}</ol>;
  });
}

export function CoachChat({ playerId, week, suggestions, onDrill }: { playerId: string; week: string; suggestions: string[]; onDrill: (d: Drill) => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => load(playerId));
  const [text, setText] = useState("");
  /** The reply so far, or null when none is on its way. */
  const [arriving, setArriving] = useState<string | null>(null);
  const [error, setError] = useState<CoachError | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const stop = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const field = useId();
  const busy = arriving !== null;

  // Follow the reply down, unless the reader has scrolled up to look at something.
  const pinned = useRef(true);
  useEffect(() => {
    const el = log.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, arriving, error]);

  function commit(next: ChatMessage[]) {
    setMessages(next);
    keep(playerId, next);
  }

  async function send(conversation: ChatMessage[]) {
    commit(conversation);
    setError(null);
    setArriving("");
    pinned.current = true;
    const control = new AbortController();
    stop.current = control;
    let reply = "";
    let failed: CoachError | null = null;
    try {
      await ask(conversation, week, control.signal, (l) => {
        if (l.left !== undefined) setLeft(l.left);
        if (l.t) setArriving((reply += l.t));
      });
    } catch (e) {
      if (!control.signal.aborted) failed = e instanceof CoachError ? e : new CoachError(OFFLINE);
    }
    // Started again meanwhile: this reply belongs to a conversation that's gone.
    if (stop.current !== control) return;
    stop.current = null;
    // What had arrived is kept when stopped on purpose, and dropped when it broke: Try again asks afresh.
    if (!failed && reply.trim()) commit([...conversation, { role: "assistant", content: reply }]);
    setArriving(null);
    setError(failed);
  }

  function submit(words: string) {
    const content = words.trim();
    if (!content || busy) return;
    setText("");
    void send([...messages, { role: "user", content }]);
  }

  function restart() {
    stop.current?.abort();
    stop.current = null;
    commit([]);
    setArriving(null);
    setError(null);
    input.current?.focus();
  }

  const empty = messages.length === 0;
  const unanswered = !busy && messages.at(-1)?.role === "user";

  return (
    <section aria-labelledby={`${field}-title`} id="ask" className="max-w-[62rem] scroll-mt-24">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 id={`${field}-title`} className="text-3xl">
            Ask the coach
          </h2>
          <p className="mt-3 max-w-[36rem] text-chalk-dim">
            An AI that sees your card&apos;s numbers, this week&apos;s sessions and what you write, but not your name. It can be wrong. For pain or an injury, see a doctor or physio.
          </p>
        </div>
        {empty ? null : (
          <button type="button" className="btn btn-line btn-sm" onClick={restart}>
            Start a new chat
          </button>
        )}
      </div>

      <div className="panel mt-6 overflow-hidden">
        <div
          ref={log}
          role="log"
          aria-label="Conversation with the coach"
          aria-busy={busy}
          data-lenis-prevent={empty ? undefined : ""}
          tabIndex={empty ? undefined : 0}
          className="coach-log thin-scroll"
          onScroll={(e) => {
            const el = e.currentTarget;
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }}
        >
          {empty ? (
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} type="button" className="btn btn-line btn-sm h-auto py-1.5 text-left font-medium" onClick={() => submit(s)}>
                  {s}
                </button>
              ))}
            </div>
          ) : (
            messages.map((m, i) =>
              m.role === "user" ? (
                <p key={i} className="coach-said-you">
                  <span className="sr-only">You: </span>
                  {m.content}
                </p>
              ) : (
                <div key={i} className="coach-said">
                  <span className="sr-only">Coach: </span>
                  <Reply text={m.content} onDrill={onDrill} />
                </div>
              ),
            )
          )}
          {busy ? (
            <div className="coach-said">
              {arriving ? (
                <Reply text={arriving} onDrill={onDrill} />
              ) : (
                <p className="flex items-center gap-2.5 text-chalk-dim">
                  <Spinner /> Thinking about it
                </p>
              )}
            </div>
          ) : null}
          {error || unanswered ? (
            <div role={error ? "alert" : undefined} className="flex flex-wrap items-center gap-3 text-sm">
              {error ? <p className="text-warn">{error.message}</p> : <p className="text-chalk-dim">No answer yet.</p>}
              {error?.again === false ? null : (
                <button type="button" className="btn btn-line btn-sm" onClick={() => void send(messages)}>
                  Try again
                </button>
              )}
            </div>
          ) : null}
        </div>

        <form
          className="flex items-end gap-2 border-t border-white/10 p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit(text);
          }}
        >
          <label htmlFor={field} className="sr-only">
            Your message
          </label>
          <textarea
            ref={input}
            id={field}
            rows={1}
            maxLength={MAX_MESSAGE}
            value={text}
            placeholder="Ask a question"
            className="input field-sizing-content max-h-40 min-w-0 flex-1 resize-none"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              submit(text);
            }}
          />
          {busy ? (
            <button type="button" className="btn btn-line" onClick={() => stop.current?.abort()}>
              Stop
            </button>
          ) : (
            <button type="submit" className="btn" disabled={!text.trim()}>
              Send
            </button>
          )}
        </form>
      </div>
      {left !== null && left <= 5 ? (
        <p className="field-hint">{left === 0 ? "That was your last message for today." : `${left} ${left === 1 ? "message" : "messages"} left today.`}</p>
      ) : null}
    </section>
  );
}
