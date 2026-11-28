/**
 * #3 (live voice test): a barge-in aborted the reply's OpenAI TTS request; LiveKit reported the SDK's
 * `APIUserAbortError` ("Request was aborted.") as a `tts_error` with `recoverable: false` and our session `error`
 * handler ended the encounter. Free: the OpenAI request is aborted before it is sent (no network, no paid call).
 */
import { EventEmitter } from "node:events";
import { initializeLogger, tts as lkTts } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import type { VoiceProfile } from "@vip/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { isAbortError } from "../src/abort.js";
import { wireSessionEvents } from "../src/pipelines/cascade/index.js";
import { handleSessionError } from "../src/pipelines/sessionErrors.js";
import { createVoiceProviders } from "../src/providers/index.js";
import { quietSttFactory, quietTtsAdapter } from "../src/providers/quietAborts.js";
import type { SttFactory } from "../src/providers/types.js";

/** Stand-in for the OpenAI SDK 6.x `APIUserAbortError`: its `name` stays "Error", as in the SDK. */
class APIUserAbortError extends Error {
  /** Same message as the SDK. */
  constructor() {
    super("Request was aborted.");
  }
}

/** A TTS error event as LiveKit's ChunkedStream emits it for an aborted OpenAI request. */
const abortedTtsError = () => ({
  type: "tts_error" as const,
  timestamp: 0,
  label: "openai.TTS",
  error: new APIUserAbortError(),
  recoverable: false,
});

const voice: VoiceProfile = { ttsVoice: "coral", baseInstructions: "", allowedTags: [], speed: 1 };

/**
 * Run one synthesis whose request is aborted before it is sent and collect the TTS's `error` events.
 * @param t TTS under test.
 * @returns The error events.
 */
async function abortedSynthesis(t: lkTts.TTS): Promise<Parameters<lkTts.TTSCallbacks["error"]>[0][]> {
  const errors: Parameters<lkTts.TTSCallbacks["error"]>[0][] = [];
  t.on("error", (e) => errors.push(e));
  const ac = new AbortController();
  ac.abort();
  for await (const _ of t.synthesize("Hello there.", undefined, ac.signal)) {
    /* no audio */
  }
  await new Promise((r) => setTimeout(r, 10));
  return errors;
}

/**
 * Collect the side effects of the session error handler.
 * @returns Context and the recorded `publish` / `end` calls.
 */
function recorder() {
  const published: unknown[] = [];
  const ended: string[] = [];
  const ctx = { publish: (e: unknown) => published.push(e), encounter: { end: (r: string) => ended.push(r) } } as never;
  return { ctx, published, ended };
}

describe("isAbortError (#3)", () => {
  it("#3: recognises AbortError, the OpenAI SDK's APIUserAbortError and LiveKit-wrapped aborts; not other errors", () => {
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError(new APIUserAbortError())).toBe(true);
    expect(isAbortError(abortedTtsError())).toBe(true);
    expect(isAbortError({ error: abortedTtsError() })).toBe(true);
    expect(isAbortError(new Error("wrapped", { cause: new DOMException("x", "AbortError") }))).toBe(true);
    expect(isAbortError(new Error("Request was aborted."))).toBe(false);
    expect(isAbortError(new Error("401 Unauthorized"))).toBe(false);
    expect(isAbortError({ type: "tts_error", error: new Error("boom"), recoverable: false })).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
    expect(isAbortError("AbortError")).toBe(false);
  });
});

describe("OpenAI TTS adapter (#3)", () => {
  // LiveKit's streams log through its logger (normally initialised by the worker CLI).
  beforeAll(() => initializeLogger({ pretty: false, level: "silent" }));

  it("#3 root cause: the plain plugin TTS reports an aborted request as a non-recoverable tts_error", async () => {
    const plain = new lkTts.StreamAdapter(
      new openai.TTS({ model: "gpt-4o-mini-tts", voice: "coral", speed: 1, apiKey: "test", baseURL: "http://127.0.0.1:9" }),
    );
    const errors = await abortedSynthesis(plain);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ type: "tts_error", recoverable: false });
    expect(String(errors[0]?.error)).toContain("Request was aborted.");
  });

  it("#3: the provider TTS from createVoiceProviders ends an aborted request quietly (no error event)", async () => {
    const t = createVoiceProviders({ OPENAI_API_KEY: "test" }).tts.forReply({ tts: { voice: "coral", instructions: "", speed: 1 } }, voice);
    expect(await abortedSynthesis(t)).toEqual([]);
  });
});

describe("quietAborts: provider-independent abort filter (#3 review)", () => {
  /** A real TTS error event (not an abort). */
  const realError = () => ({ type: "tts_error" as const, timestamp: 0, label: "x", error: new Error("429 quota"), recoverable: false });

  it("#3 review: any adapter's TTS drops abort errors, passes real ones, keeps its identity and is filtered once", () => {
    const inner = new EventEmitter();
    const adapter = quietTtsAdapter({ forReply: () => inner as unknown as lkTts.TTS });
    const t1 = adapter.forReply({ tts: { voice: "x", instructions: "", speed: 1 } }, voice);
    const t2 = adapter.forReply({ tts: { voice: "x", instructions: "", speed: 1 } }, voice);
    expect(t1).toBe(inner);
    expect(t2).toBe(inner);
    const seen: unknown[] = [];
    inner.on("error", (e) => seen.push(e));
    inner.on("metrics_collected", (m) => seen.push(m));
    expect(inner.emit("error", abortedTtsError())).toBe(false);
    expect(inner.emit("error", { ...abortedTtsError(), error: new DOMException("x", "AbortError") })).toBe(false);
    const real = realError();
    inner.emit("error", real);
    inner.emit("metrics_collected", { ttfbMs: 1 });
    expect(seen).toEqual([real, { ttfbMs: 1 }]);
  });

  it("#75: quietTtsAdapter covers forSegment too, and omits it when the adapter has none", () => {
    const inner = new EventEmitter();
    const calls: string[] = [];
    const adapter = quietTtsAdapter({
      forReply: () => new EventEmitter() as unknown as lkTts.TTS,
      forSegment: (_r, instructions) => (calls.push(instructions), inner as unknown as lkTts.TTS),
    });
    const t = adapter.forSegment!({ tts: { voice: "x", instructions: "", speed: 1 } }, "sad", voice);
    expect(t).toBe(inner);
    expect(calls).toEqual(["sad"]);
    const seen: unknown[] = [];
    inner.on("error", (e) => seen.push(e));
    expect(inner.emit("error", abortedTtsError())).toBe(false);
    inner.emit("error", realError());
    expect(seen).toHaveLength(1);
    expect(quietTtsAdapter({ forReply: () => inner as unknown as lkTts.TTS }).forSegment).toBeUndefined();
  });

  it("#3 review: any STT factory's instances drop abort errors and pass real ones", () => {
    const stt = quietSttFactory(() => new EventEmitter() as unknown as ReturnType<SttFactory>)();
    const seen: unknown[] = [];
    (stt as unknown as EventEmitter).on("error", (e) => seen.push(e));
    (stt as unknown as EventEmitter).emit("error", { type: "stt_error", error: new APIUserAbortError(), recoverable: false });
    const real = { type: "stt_error", error: new Error("down"), recoverable: false };
    (stt as unknown as EventEmitter).emit("error", real);
    expect(seen).toEqual([real]);
  });
});

describe("handleSessionError (#3)", () => {
  it("#3: an aborted TTS request does not end the encounter and publishes nothing", () => {
    const r = recorder();
    handleSessionError({ error: abortedTtsError() }, r.ctx);
    expect(r.ended).toEqual([]);
    expect(r.published).toEqual([]);
  });

  it("#3: a genuine non-recoverable error still ends the encounter; a recoverable one only publishes", () => {
    const r = recorder();
    handleSessionError({ error: { type: "tts_error", timestamp: 0, label: "t", error: new Error("boom"), recoverable: true } }, r.ctx);
    expect(r.ended).toEqual([]);
    handleSessionError({ error: { type: "tts_error", timestamp: 0, label: "t", error: new Error("401"), recoverable: false } }, r.ctx);
    expect(r.ended).toEqual(["error"]);
    expect(r.published).toEqual([
      { type: "error", message: expect.any(String), recoverable: true },
      { type: "error", message: expect.any(String), recoverable: false },
    ]);
  });

  it("#3: cascade session wiring: an aborted TTS request keeps the encounter; a real failure ends it", () => {
    const r = recorder();
    const session = Object.assign(new EventEmitter(), { agentState: "speaking" });
    wireSessionEvents(session as never, {} as never, r.ctx);
    session.emit("error", { type: "error", error: abortedTtsError(), createdAt: 0 });
    expect(r.ended).toEqual([]);
    session.emit("error", { type: "error", error: { type: "stt_error", error: new Error("down"), recoverable: false }, createdAt: 0 });
    expect(r.ended).toEqual(["error"]);
  });
});
