import { realtimeModelId } from "../providers/openaiRealtime.js";
/** Pipeline registry: `pickPipeline` order is dispatch metadata, then env `VOICE_PIPELINE`, then `cascade`. */
import { DEFAULT_VOICE_PIPELINE, type DispatchMetadata, type VoicePipeline } from "@vip/shared";
import { cascadePipeline } from "./cascade/index.js";
import { realtimePipeline } from "./realtime/index.js";
import type { VoicePipelineImpl } from "./types.js";

export type { PipelineContext, VoicePipelineImpl } from "./types.js";

/**
 * Choose the pipeline name without instantiating it.
 * @param meta Dispatch metadata.
 * @param env Environment (`VOICE_PIPELINE`).
 * @returns The pipeline name.
 * @throws On an unknown `VOICE_PIPELINE` value.
 */
export function pickPipelineName(meta: Pick<DispatchMetadata, "pipeline">, env: Record<string, string | undefined>): VoicePipeline {
  const raw = meta.pipeline ?? (env.VOICE_PIPELINE || undefined) ?? DEFAULT_VOICE_PIPELINE;
  if (raw !== "cascade" && raw !== "realtime") throw new Error(`unknown voice pipeline: ${String(raw)}`);
  return raw;
}

/**
 * Choose the pipeline implementation.
 * @param meta Dispatch metadata.
 * @param env Environment (`VOICE_PIPELINE`).
 * @returns The implementation.
 * @throws For unknown names.
 */
export function pickPipeline(meta: Pick<DispatchMetadata, "pipeline">, env: Record<string, string | undefined>): VoicePipelineImpl {
  const name = pickPipelineName(meta, env);
  if (name === "realtime") return realtimePipeline;
  return cascadePipeline;
}

/**
 * Model labels for the turn log (`TurnLogLine.models`) of one voice session.
 * Pipeline A (realtime) speaks, transcribes and synthesises in one model, so `speaker` is `realtime:<model>` and
 * there is no separate STT / TTS label (T-CM10 brief §4).
 * @param pipelineName The session's pipeline.
 * @param cfg Engine config parts: speaker mode, speaker model, optional analyzer model.
 * @param providers Cascade provider labels.
 * @param env Process env (`REALTIME_MODEL`).
 * @returns The `models` object for `createEncounter`.
 */
export function voiceModelLabels(
  pipelineName: string,
  cfg: { speaker: string; speakerModel: string; analyzerModel?: string | undefined },
  providers: { sttModel: string; ttsModel: string },
  env: Record<string, string | undefined>,
): { speaker: string; analyzer?: string; stt?: string; tts?: string } {
  const analyzer = cfg.analyzerModel ? { analyzer: cfg.analyzerModel } : {};
  if (pipelineName === "realtime") return { speaker: `realtime:${realtimeModelId(env)}`, ...analyzer };
  return {
    speaker: cfg.speaker === "llm" ? cfg.speakerModel : cfg.speaker,
    ...analyzer,
    stt: providers.sttModel,
    tts: providers.ttsModel,
  };
}
