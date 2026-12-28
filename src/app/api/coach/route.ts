import { createClient } from "@supabase/supabase-js";
import OpenAI, { APIError, APIUserAbortError } from "openai";
import { coachConfig } from "@/lib/coach-config";
import { instructions, readRequest } from "@/lib/coach-prompt";
import { cleanPrefs, weeklyPlan, withProgress, type DoneSession } from "@/lib/domain/training";
import { toPlayer } from "@/lib/player-row";

/** Seconds a reply may take from start to finish. */
export const maxDuration = 60;

const MAX_BODY = 60_000;
const MAX_REPLY_TOKENS = 2500;

/** `final` tells the page that sending the same message again won't help. */
const refuse = (status: number, error: string, final = false) => Response.json({ error, final }, { status });

const LIMITS = {
  player: "You've had your 20 messages for today. The coach is back tomorrow.",
  site: "The coach has answered as many questions as it can today. Try again tomorrow.",
};
const FILTERED = "The safety filter blocked that message. Try wording it differently.";

/** What went wrong with Azure, in words for the player. The details go to the server's log. */
function explain(e: unknown): [status: number, message: string, final?: boolean] {
  if (!(e instanceof APIError)) return [502, "The coach couldn't be reached."];
  if (e.code === "content_filter") return [400, FILTERED, true];
  if (e.status === 429) return [429, "The coach is busy. Wait a minute and try again."];
  if (e.status === 401 || e.status === 403) return [503, "The coach can't sign in to Azure. Whoever runs this site needs to check its key."];
  if (e.status === 404 || e.status === 410) return [503, "The coach's model isn't available on Azure. Whoever runs this site needs to check its deployment."];
  return [502, "The coach couldn't answer."];
}

/** Only what helps find the fault: never the player's message. */
const note = (e: unknown) =>
  console.error("coach:", e instanceof APIError ? `${e.status ?? "no status"} ${e.code ?? ""} ${e.name}` : e instanceof Error ? e.name : "unknown error");

/**
 * Answers one message to the coach. The reply is sent a line at a time, each a small JSON
 * object: { left } first, then { t } for each piece of text, and { done } or { error } last.
 */
export async function POST(req: Request) {
  const config = coachConfig();
  if (!config) return refuse(503, "The coach isn't set up on this site yet.");

  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return refuse(401, "Sign in to talk to the coach.");
  // Acts as the player, so the database's own rules decide what can be read.
  const db = createClient(config.supabaseUrl, config.supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: auth } = await db.auth.getUser(token);
  if (!auth.user) return refuse(401, "Your sign-in has run out. Reload the page and sign in again.");

  const raw = await req.text();
  if (raw.length > MAX_BODY) return refuse(413, "That's too long. Start a new chat.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return refuse(400, "Reload the page and try again.");
  }
  const asked = readRequest(body);
  if ("error" in asked) return refuse(400, asked.error);

  const { data: row, error: rowError } = await db.from("players").select("*").eq("owner", auth.user.id).maybeSingle();
  if (rowError) return refuse(502, "Your card couldn't be loaded.");
  if (!row) return refuse(403, "Make your player card first, so the coach knows how you play.");
  const player = toPlayer(row);

  const [prefsRow, doneRows, allowance] = await Promise.all([
    db.from("training_prefs").select("days, minutes, place, partner").eq("player_id", player.id).maybeSingle(),
    db.from("training_sessions").select("week, slot, title, minutes, blocks").eq("player_id", player.id).eq("week", asked.week),
    db.rpc("use_coach"),
  ]);
  if (allowance.error) return refuse(503, "The coach isn't available right now. Try again later.");
  const { ok, left, why } = allowance.data as { ok: boolean; left?: number; why?: keyof typeof LIMITS };
  if (!ok) return refuse(429, LIMITS[why ?? "site"], true);

  const prefs = cleanPrefs(prefsRow.data);
  const done = (doneRows.data ?? []).map((d) => ({ ...d, at: 0 })) as DoneSession[];
  const sessions = withProgress(weeklyPlan(player, prefs, asked.week), done, asked.week);

  const azure = new OpenAI({ baseURL: config.baseURL, apiKey: config.apiKey, maxRetries: 1, timeout: 50_000 });
  // Stops the model when the player presses stop or leaves, so nobody pays for the rest.
  const stop = new AbortController();
  req.signal.addEventListener("abort", () => stop.abort());

  let reply;
  try {
    reply = await azure.responses.create(
      {
        model: config.deployment,
        instructions: instructions(player, prefs, sessions),
        input: asked.messages,
        max_output_tokens: MAX_REPLY_TOKENS,
        store: false,
        stream: true,
      },
      { signal: stop.signal },
    );
  } catch (e) {
    if (e instanceof APIUserAbortError) return new Response(null, { status: 499 });
    note(e);
    return refuse(...explain(e));
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: object) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      try {
        send({ left });
        let ended = false;
        for await (const event of reply) {
          if (event.type === "response.output_text.delta" || event.type === "response.refusal.delta") send({ t: event.delta });
          else if (event.type === "response.completed") {
            send({ done: true });
            ended = true;
          } else if (event.type === "response.incomplete") {
            const filtered = event.response.incomplete_details?.reason === "content_filter";
            send({ error: filtered ? "The safety filter stopped that reply. Try asking another way." : "That reply was too long to finish. Ask for a shorter one." });
            ended = true;
          } else if (event.type === "response.failed" || event.type === "error") {
            const code = event.type === "error" ? event.code : event.response.error?.code;
            console.error("coach: reply failed", code ?? "");
            send({ error: "The coach stopped partway." });
            ended = true;
          }
        }
        if (!ended) send({ error: "The coach stopped partway." });
        controller.close();
      } catch (e) {
        if (stop.signal.aborted) return;
        note(e);
        send({ error: explain(e)[1] });
        controller.close();
      }
    },
    cancel() {
      stop.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
