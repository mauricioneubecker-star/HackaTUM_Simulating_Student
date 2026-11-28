/** The AgentSession `error` handler shared by both pipelines (cascade, realtime). */
import type { voice } from "@livekit/agents";
import { isAbortError } from "../abort.js";
import { debugLog } from "../debugLog.js";
import type { PipelineContext } from "./types.js";

/** The part of LiveKit's `ErrorEvent` the handler reads (`error` is a TTSError / STTError / LLMError / …). */
export type SessionErrorEvent = Pick<voice.ErrorEvent, "error">;

/**
 * Handle one session `error` event. An abort (barge-in, cancelled preemptive generation, closed TTS request; see
 * `isAbortError`) is normal and only logged at debug level (#3): LiveKit 1.11 reports some of them as
 * `recoverable: false`, which used to end the encounter. Any other error is published as a `vip.state` `error`; a
 * non-recoverable one ends the encounter (reason "error").
 *
 * The abort skip here is only a fallback. The real filter sits at the provider seam (`providers/quietAborts.ts`):
 * by the time an abort reaches this handler, LiveKit's `AgentSession._onError` has already counted it (it closes the
 * session after more than 3 non-recoverable `tts_error`s, or at once for a non-APIError `stt_error`).
 * @param ev The session's `error` event.
 * @param ctx State publishing and the Encounter.
 * @returns Nothing.
 */
export function handleSessionError(ev: SessionErrorEvent, ctx: Pick<PipelineContext, "publish" | "encounter">): void {
  const inner = (ev.error as { error?: unknown }).error ?? ev.error;
  if (isAbortError(ev.error)) {
    debugLog("session error ignored, request aborted by an interruption", { error: String(inner) });
    return;
  }
  const recoverable = ev.error.recoverable !== false;
  console.warn(`[vip] session error (recoverable=${recoverable}): ${String(inner)}`);
  ctx.publish({ type: "error", message: "A voice component had a problem.", recoverable });
  if (!recoverable) ctx.encounter.end("error");
}
