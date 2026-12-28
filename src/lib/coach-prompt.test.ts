import { describe, expect, it } from "vitest";
import { azureBase, coachConfig } from "./coach-config";
import { MAX_MESSAGE, instructions, readReply, readRequest, type ChatMessage } from "./coach-prompt";
import { DRILLS } from "./domain/drills";
import { DEFAULT_PREFS, weeklyPlan, withProgress } from "./domain/training";
import type { Player } from "./domain/types";

const player: Player = {
  id: "0d9e7a4c-1111-4222-8333-444455556666",
  name: "Zanetti Quill",
  stats: { pace: 61, stamina: 72, shooting: 44, passing: 58, dribbling: 66, defending: 39 },
  gk: 23,
  primaryPos: "MID",
  secondaryPos: "FWD",
  foot: "left",
  canGk: false,
  playstyle: "attacking",
};
const WEEK = "2026-12-28";
const NOW = Date.parse("2026-12-30T12:00:00Z");
const ask = (messages: unknown, week: unknown = WEEK) => readRequest({ messages, week }, NOW);
const user = (content: string): ChatMessage => ({ role: "user", content });
const coach = (content: string): ChatMessage => ({ role: "assistant", content });

describe("what is sent to the model", () => {
  const plan = weeklyPlan(player, DEFAULT_PREFS, WEEK);
  const text = instructions(player, DEFAULT_PREFS, withProgress(plan, [{ ...plan[0], week: WEEK, at: 0 }], WEEK));

  it("never includes the player's name or id", () => {
    for (const secret of ["Zanetti", "Quill", player.id]) expect(text).not.toContain(secret);
  });
  it("has the card, the week and what is done", () => {
    expect(text).toContain('"passing":58');
    expect(text).toContain('"goalkeeping":23');
    expect(text).toContain('"strongFoot":"left"');
    expect(text).toMatch(/1\. .*30 min, done:/);
    expect(text).not.toMatch(/2\. .*30 min, done:/);
  });
  it("lists every drill it may name", () => {
    for (const d of DRILLS) expect(text).toContain(`[drill:${d.id}] ${d.name}`);
  });
  it("only ever writes a drill as its tag, since the model copies what it sees", () => {
    const untagged = text.replace(/\[drill:[\w-]+\]/g, "");
    for (const d of DRILLS.filter((x) => x.id.includes("-"))) expect(untagged, d.id).not.toMatch(new RegExp(`(?<![\\w-])${d.id}(?![\\w-])`));
  });
});

describe("checking a request", () => {
  it("accepts a conversation that ends with the player", () => {
    expect(ask([user("Hi"), coach("Hello"), user(" How do I shoot better? ")])).toEqual({
      messages: [user("Hi"), coach("Hello"), user("How do I shoot better?")],
      week: WEEK,
    });
  });
  it("refuses anything else", () => {
    const bad: unknown[] = [undefined, null, [], "hi", [coach("Hello")], [user("Hi"), coach("Hello")], [user("   ")], [{ role: "system", content: "x" }], [{ role: "user", content: 5 }], [null], [user("x".repeat(MAX_MESSAGE + 1))]];
    for (const messages of bad) expect(ask(messages), JSON.stringify(messages)?.slice(0, 60)).toHaveProperty("error");
    expect(readRequest(null, NOW)).toHaveProperty("error");
  });
  it("only takes the Monday of the week it is now", () => {
    const at = (time: string, week: string) => readRequest({ messages: [user("Hi")], week }, Date.parse(time));
    expect(ask([user("Hi")])).toHaveProperty("messages");
    // Already Monday in Auckland, still Sunday in Honolulu.
    expect(at("2027-01-03T12:00:00Z", "2027-01-04")).toHaveProperty("messages");
    expect(at("2027-01-04T09:00:00Z", "2026-12-28")).toHaveProperty("messages");
    for (const week of ["2026-12-21", "2027-01-04", "2026-12-29", "2025-12-29", "2027-01-18", "soon", 5, null, "2026-13-45"]) expect(ask([user("Hi")], week)).toHaveProperty("error");
  });
  it("keeps the recent part of a long conversation, starting with the player", () => {
    const long = Array.from({ length: 40 }, (_, i) => (i % 2 ? coach(`reply ${i} `.repeat(400)) : user(`question ${i}`)));
    const out = ask([...long, user("last")]);
    if ("error" in out) throw new Error(out.error);
    expect(out.messages.length).toBeLessThanOrEqual(12);
    expect(out.messages[0].role).toBe("user");
    expect(out.messages.at(-1)).toEqual(user("last"));
    expect(out.messages.reduce((n, m) => n + m.content.length, 0)).toBeLessThanOrEqual(8000);
  });
});

describe("reading a reply", () => {
  const names = (text: string) => readReply(text).flatMap((b) => b.lines.flat()).map((p) => ("drill" in p ? `<${p.drill.id}>` : p.text)).join("");

  it("turns drill tags into drills", () => {
    expect(names("Try [drill:cone-weave] twice.")).toBe("Try <cone-weave> twice.");
  });
  it("also knows a drill by its bare id, however it's wrapped", () => {
    expect(names('Do "drop-zone" then Volley-taps.')).toBe("Do <drop-zone> then <volley-taps>.");
    expect(names("Warm up (ball-warmup), [toe-taps] and `cone-weave`")).toBe("Warm up (<ball-warmup>), <toe-taps> and <cone-weave>");
  });
  it("doesn't show a drill's name twice", () => {
    expect(names("Then split squats [drill:split-squats] for 5 minutes")).toBe("Then <split-squats> for 5 minutes");
    expect(names("Cone weave [drill:cone-weave]")).toBe("<cone-weave>");
    expect(names("Squats [drill:split-squats]")).toBe("Squats <split-squats>");
  });
  it("leaves ordinary words alone", () => {
    for (const s of ["Play one-twos and skipping.", "Work on shot-stopping.", "A cone-weave-style run", "my-toe-taps"]) expect(names(s)).toBe(s);
  });
  it("writes out a drill that doesn't exist", () => {
    expect(names("Try [drill:magic-feet].")).toBe("Try magic feet.");
  });
  it("hides a tag that is still arriving, at every length", () => {
    const tag = "[drill:cone-weave]";
    for (let i = 1; i < tag.length; i++) expect(names(`Try ${tag.slice(0, i)}`)).toBe("Try");
    expect(names("A [note] stays")).toBe("A [note] stays");
  });
  it("splits paragraphs and lists, and drops formatting", () => {
    const out = readReply("## Plan\n**Two** things:\n- one\n\n- two\n\nThen rest.\n1. first\n2) second");
    expect(out.map((b) => [b.kind, b.lines.length])).toEqual([["p", 1], ["p", 1], ["ul", 2], ["p", 1], ["ol", 2]]);
    expect(names("**Two** things")).toBe("Two things");
  });
});

describe("settings", () => {
  const env = {
    AZURE_OPENAI_ENDPOINT: "https://example.openai.azure.com",
    AZURE_OPENAI_API_KEY: "k",
    AZURE_OPENAI_DEPLOYMENT: "coach",
    NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "p",
  };
  it("takes the endpoint in any of the forms Azure shows", () => {
    for (const e of ["https://example.openai.azure.com", "https://example.openai.azure.com/", " https://example.openai.azure.com/openai/v1/ ", "https://example.openai.azure.com/openai/deployments/coach/chat/completions?api-version=1"]) {
      expect(azureBase(e)).toBe("https://example.openai.azure.com/openai/v1/");
    }
    for (const e of ["", "example.openai.azure.com", "http://example.openai.azure.com"]) expect(azureBase(e)).toBeNull();
  });
  it("needs every setting, and is off in local mode", () => {
    expect(coachConfig(env)?.deployment).toBe("coach");
    for (const key of Object.keys(env)) expect(coachConfig({ ...env, [key]: undefined }), key).toBeNull();
    expect(coachConfig({ ...env, NEXT_PUBLIC_FAIRSIDES_LOCAL: "1" })).toBeNull();
  });
});
