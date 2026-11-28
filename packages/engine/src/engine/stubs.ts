/**
 * Stubs for the engine's dependency bundle (T-CM2 S1.0). Each throwing stub names the checkpoint that
 * makes it real; T-CM3 replaces the persona parts with `personaDeps()` in its S1.6.
 */
import type { EngineDeps, LlmStreamItem, Speaker, SpeakerContext } from "@vip/shared";

/**
 * Error for a part that is not built yet.
 * @param step Checkpoint that implements it, e.g. "S1.4a".
 * @returns Error with message `not implemented (T-CM2 <step>)`.
 */
export function notImplemented(step: string): Error {
  return new Error(`not implemented (T-CM2 ${step})`);
}

/** Analyzer factory stub; RuleAnalyzer comes in S1.2. */
export const stubAnalyzer: EngineDeps["analyzer"] = () => {
  throw notImplemented("S1.2");
};

/** Policy factory stub; RuleDisclosurePolicy comes in S1.3a. */
export const stubPolicy: EngineDeps["policy"] = () => {
  throw notImplemented("S1.3a");
};

/**
 * Persona-side stubs with the same shape as T-CM3's `personaDeps()`, so its S1.6 swaps one call.
 * @returns personaFactory, affectModel, voiceStyler, markupParser (throw S1.4a) and the `llm` speaker (not wired).
 */
export function stubPersonaDeps(): Pick<EngineDeps, "personaFactory" | "affectModel" | "voiceStyler" | "markupParser"> & {
  speakers: Pick<EngineDeps["speakers"], "llm">;
} {
  return {
    personaFactory: {
      build: () => {
        throw notImplemented("S1.4a");
      },
    },
    affectModel: () => {
      throw notImplemented("S1.4a");
    },
    voiceStyler: {
      instructions: () => {
        throw notImplemented("S1.4a");
      },
    },
    markupParser: () => {
      throw notImplemented("S1.4a");
    },
    speakers: {
      llm: () => ({
        // eslint-disable-next-line require-yield
        async *stream(): AsyncIterable<LlmStreamItem> {
          throw new Error("LlmSpeaker not wired (T-CM3 S1.6)");
        },
      }),
    },
  };
}

/**
 * Deterministic Speaker without an LLM (SPEAKER=template): the free mode for CLI, voice dev and engine tests.
 * S1.4a: opener on turn 0, then each released fact's wording + ` {F-id}`, ICE + ` {I-id}`, deflection lines,
 * the exit line last, "Mm." if nothing applies (brief §3).
 */
export class TemplateSpeaker implements Speaker {
  /**
   * @param _ctx Released facts, persona, affect, history.
   * @param _signal Abort signal.
   * @returns Raw markup deltas, then usage (S1.4a).
   */
  // eslint-disable-next-line require-yield
  async *stream(_ctx: SpeakerContext, _signal: AbortSignal): AsyncIterable<LlmStreamItem> {
    throw notImplemented("S1.4a");
  }
}
