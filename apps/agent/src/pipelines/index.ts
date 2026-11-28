/** Pipeline registry: `pickPipeline` order is dispatch metadata, then env `VOICE_PIPELINE`, then `cascade`. */
import { DEFAULT_VOICE_PIPELINE, type DispatchMetadata, type VoicePipeline } from "@vip/shared";
import { cascadePipeline } from "./cascade/index.js";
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
 * @throws For `realtime` (not implemented, T-CM10) and for unknown names.
 */
export function pickPipeline(meta: Pick<DispatchMetadata, "pipeline">, env: Record<string, string | undefined>): VoicePipelineImpl {
  const name = pickPipelineName(meta, env);
  if (name === "realtime") throw new Error("voice pipeline 'realtime' not implemented (T-CM10)");
  return cascadePipeline;
}
