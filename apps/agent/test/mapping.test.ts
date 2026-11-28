import { describe, expect, it } from "vitest";
import { pickEngineCall, takeAwaitingReply, type ChatItemLike } from "../src/pipelines/cascade/pickEngineCall.js";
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
      studentInterrupted: false,
    });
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
    expect(takeAwaitingReply(q, "Twenty a")?.replyId).toBe("r2");
    expect(q).toEqual([]);
  });

  it("falls back to the oldest reply", () => {
    const q = [{ replyId: "r1", text: "Hello" }];
    expect(takeAwaitingReply(q, "")?.replyId).toBe("r1");
    expect(takeAwaitingReply([], "x")).toBeUndefined();
  });
});

describe("pickPipeline", () => {
  it("orders metadata, env, default", () => {
    expect(pickPipeline({}, {}).name).toBe("cascade");
    expect(pickPipeline({ pipeline: "cascade" }, { VOICE_PIPELINE: "realtime" }).name).toBe("cascade");
  });

  it("throws for realtime and unknown names", () => {
    expect(() => pickPipeline({}, { VOICE_PIPELINE: "realtime" })).toThrow(/not implemented \(T-CM10\)/);
    expect(() => pickPipeline({}, { VOICE_PIPELINE: "x" })).toThrow(/unknown voice pipeline/);
  });
});
