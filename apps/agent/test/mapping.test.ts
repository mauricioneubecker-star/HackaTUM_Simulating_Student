import { describe, expect, it } from "vitest";
import { normaliseForMatch, pickEngineCall, takeAwaitingReply, type ChatItemLike } from "../src/pipelines/cascade/pickEngineCall.js";
import { pickPipeline } from "../src/pipelines/index.js";

const user = (id: string, text: string): ChatItemLike => ({ id, type: "message", role: "user", textContent: text });
const bot = (id: string, text: string, interrupted = false): ChatItemLike => ({
  id,
  type: "message",
  role: "assistant",
  textContent: text,
  interrupted,
});

describe("pickEngineCall", () => {
  it("opens first, whatever the items are", () => {
    expect(pickEngineCall([], undefined, false)).toEqual({ kind: "open" });
    expect(pickEngineCall([user("u1", "hi")], undefined, false)).toEqual({ kind: "open" });
  });

  it("turns on a new user message", () => {
    expect(pickEngineCall([bot("a0", "Hello"), user("u1", " Do you smoke? ")], undefined, true)).toEqual({
      kind: "turn",
      text: "Do you smoke?",
      itemId: "u1",
      itemIds: ["u1"],
      studentInterrupted: false,
    });
  });

  it("re-review #3: quick turns send unanswered messages that never reached the engine together with the last", () => {
    const items = [user("u0", "Hi"), bot("a0", "Hello"), user("u1", "Do you smoke?"), user("u2", "Any chest pain?")];
    // u0 answered, u1's call was aborted before it reached the engine.
    expect(pickEngineCall(items, "u0", true, new Set(["u0"]))).toMatchObject({
      kind: "turn",
      text: "Do you smoke? Any chest pain?",
      itemId: "u2",
      itemIds: ["u1", "u2"],
    });
    // u1 reached the engine (its reply was aborted): only the last message is sent.
    expect(pickEngineCall(items, "u0", true, new Set(["u0", "u1"]))).toMatchObject({
      text: "Any chest pain?",
      itemIds: ["u2"],
    });
    // Nothing answered yet: everything before the last that never reached the engine; empty messages are skipped.
    const fresh = [user("u1", "Do you smoke?"), user("ux", "  "), user("u2", "Any chest pain?")];
    expect(pickEngineCall(fresh, undefined, true)).toMatchObject({ text: "Do you smoke? Any chest pain?", itemIds: ["u1", "u2"] });
  });

  it("skips the same id twice", () => {
    expect(pickEngineCall([user("u1", "Do you smoke?")], "u1", true)).toEqual({ kind: "none" });
  });

  it("skips empty text and missing user messages", () => {
    expect(pickEngineCall([user("u2", "   ")], "u1", true)).toEqual({ kind: "none" });
    expect(pickEngineCall([bot("a0", "Hello")], undefined, true)).toEqual({ kind: "none" });
  });

  it("reads studentInterrupted from the assistant message before the user message", () => {
    const r = pickEngineCall([bot("a0", "Hel", true), user("u1", "Stop, pain where?")], undefined, true);
    expect(r).toMatchObject({ kind: "turn", studentInterrupted: true });
  });

  it("picks the last user message", () => {
    const r = pickEngineCall([user("u1", "a"), bot("a1", "b"), user("u2", "c")], "u1", true);
    expect(r).toMatchObject({ kind: "turn", itemId: "u2", text: "c" });
  });
});

describe("takeAwaitingReply", () => {
  it("matches by heard prefix and drops older replies that never produced an item", () => {
    const q = [
      { replyId: "r1", text: "Now and then." },
      { replyId: "r2", text: "Twenty a day." },
    ];
    const r = takeAwaitingReply(q, "Twenty a");
    expect(r?.reply.replyId).toBe("r2");
    expect(r?.dropped.map((d) => d.replyId)).toEqual(["r1"]);
    expect(r?.fallback).toBe(false);
    expect(q).toEqual([]);
  });

  it("review #3: without a match falls back to the NEWEST waiting reply and flags it", () => {
    const q = [
      { replyId: "r1", text: "Now and then." },
      { replyId: "r2", text: "Twenty a day." },
    ];
    const r = takeAwaitingReply(q, "Something else entirely");
    expect(r).toMatchObject({ reply: { replyId: "r2" }, fallback: true });
    expect(r?.dropped.map((d) => d.replyId)).toEqual(["r1"]);
    expect(q).toEqual([]);
    const one = [{ replyId: "r1", text: "Hello" }];
    expect(takeAwaitingReply(one, "")).toMatchObject({ reply: { replyId: "r1" }, fallback: true });
    expect(takeAwaitingReply([], "x")).toBeUndefined();
  });

  it("#3 review: no fallback when the heard text belongs to a reply already committed as unspoken", () => {
    const q = [{ replyId: "r2", text: "Twenty a day." }];
    expect(takeAwaitingReply(q, "Not that I", ["Not that I've noticed."])).toBeUndefined();
    expect(q).toHaveLength(1); // the waiting reply stays for its own item
    // A waiting reply that matches still wins; unrelated text still falls back; empty heard text is not skipped.
    expect(takeAwaitingReply([{ replyId: "r3", text: "Not that I know." }], "Not that I", ["Not that I've noticed."])).toMatchObject({
      reply: { replyId: "r3" },
      fallback: false,
    });
    expect(takeAwaitingReply([{ replyId: "r4", text: "Hm." }], "Something else", ["Not that I've noticed."])).toMatchObject({ fallback: true });
    expect(takeAwaitingReply([{ replyId: "r5", text: "Hm." }], "", ["Not that I've noticed."])).toMatchObject({ fallback: true });
  });

  it("review #3: matches after normalising case, punctuation and whitespace runs", () => {
    const q = [
      { replyId: "r1", text: "Now and then." },
      { replyId: "r2", text: "Well,   *twenty* a day!" },
    ];
    expect(takeAwaitingReply(q, "well twenty A")).toMatchObject({ reply: { replyId: "r2" }, fallback: false });
    expect(normaliseForMatch(" Hi,\n  THERE! ")).toBe("hithere");
  });

  it("re-review #3: matches newest-first, so a stale entry with a short shared prefix does not take the commit", () => {
    const q = [
      { replyId: "r1", text: "Well, now and then." },
      { replyId: "r2", text: "Well, twenty a day." },
    ];
    const r = takeAwaitingReply(q, "Well,");
    expect(r).toMatchObject({ reply: { replyId: "r2" }, fallback: false });
    expect(r?.dropped.map((d) => d.replyId)).toEqual(["r1"]);
    expect(q).toEqual([]);
  });

  it("keeps newer replies queued when an older one matches", () => {
    const q = [
      { replyId: "r1", text: "Now and then." },
      { replyId: "r2", text: "Twenty a day." },
    ];
    expect(takeAwaitingReply(q, "now and")?.reply.replyId).toBe("r1");
    expect(q.map((r) => r.replyId)).toEqual(["r2"]);
  });
});

describe("pickPipeline", () => {
  it("orders metadata, env, default", () => {
    expect(pickPipeline({}, {}).name).toBe("cascade");
    expect(pickPipeline({ pipeline: "cascade" }, { VOICE_PIPELINE: "realtime" }).name).toBe("cascade");
  });

  it("picks realtime (T-CM10) by env and by metadata, with externalSpeaker; throws for unknown names", () => {
    expect(pickPipeline({}, { VOICE_PIPELINE: "realtime" }).name).toBe("realtime");
    expect(pickPipeline({ pipeline: "realtime" }, {}).externalSpeaker).toBe(true);
    expect(pickPipeline({}, {}).externalSpeaker).toBe(false);
    expect(() => pickPipeline({}, { VOICE_PIPELINE: "x" })).toThrow(/unknown voice pipeline/);
  });
});

describe("voiceModelLabels (T-CM10 §4)", () => {
  const providers = { sttModel: "stt-x", ttsModel: "tts-x" };
  it("labels the cascade with speaker, stt and tts", async () => {
    const { voiceModelLabels } = await import("../src/pipelines/index.js");
    expect(voiceModelLabels("cascade", { speaker: "template", speakerModel: "m" }, providers, {})).toEqual({
      speaker: "template", stt: "stt-x", tts: "tts-x",
    });
    expect(voiceModelLabels("cascade", { speaker: "llm", speakerModel: "m", analyzerModel: "a" }, providers, {}).speaker).toBe("m");
  });
  it("labels pipeline A as realtime:<model> without stt / tts", async () => {
    const { voiceModelLabels } = await import("../src/pipelines/index.js");
    expect(voiceModelLabels("realtime", { speaker: "template", speakerModel: "m" }, providers, { REALTIME_MODEL: "rt-1" })).toEqual({
      speaker: "realtime:rt-1",
    });
  });
});
