/**
 * T-CM11 S1.3: the LlmDirector. One LlmClient call per student turn with `config.brainModel`; the streamed text is
 * parsed into a BrainDecision. Every failure rejects with a BrainError (the engine then runs the rule Director);
 * a partial or empty decision is never returned. The engine owns the timeout: it aborts the signal.
 */
import {
  DEFAULT_LLM_MODE,
  type BrainDecision,
  type BrainInput,
  type EngineConfig,
  type LlmClient,
  type LlmDirector,
  type LlmRequest,
  type MvpCaseFile,
} from "@vip/shared";
import { modelParams } from "../llm/index.js";
import { buildBrainMessages } from "./prompt.js";
import { BrainError, parseBrainDecision } from "./schema.js";

/** Output token limit of a brain call (a decision is ~80 tokens; the cap stops a runaway answer). */
export const BRAIN_MAX_TOKENS = 300;
/** Temperature of a brain call on models that take one (reasoning models get `reasoning` instead). */
export const BRAIN_TEMPERATURE = 0;

/**
 * @param signal The aborted signal.
 * @returns BrainError `aborted` with the abort reason as cause.
 */
function abortedError(signal: AbortSignal): BrainError {
  return new BrainError("aborted", "brain call aborted", { cause: signal.reason });
}

/**
 * Builds the brain request: messages from buildBrainMessages, model-family params from modelParams (a temperature
 * is replaced by BRAIN_TEMPERATURE), no service tier.
 * @param input Brain input.
 * @param model `config.brainModel`.
 * @param signal Abort signal, passed through to the client.
 * @returns The request.
 */
function buildRequest(input: BrainInput, model: string, signal: AbortSignal): LlmRequest {
  const params = modelParams(model);
  return {
    model,
    messages: buildBrainMessages(input),
    maxTokens: BRAIN_MAX_TOKENS,
    ...params,
    ...(params.temperature !== undefined ? { temperature: BRAIN_TEMPERATURE } : {}),
    signal,
    meta: { kind: "brain", personaId: input.personaId, brain: input },
  };
}

/**
 * Streams the request to the end and returns the concatenated text.
 * @param llm Client.
 * @param req Request (carries the signal).
 * @param signal Abort signal of this call.
 * @returns The full text.
 * @throws {BrainError} `aborted` when the signal aborted (the client may end silently); `llm_error` when the
 *   client throws (the cause is kept; its message is left out because provider errors can quote a masked key).
 */
async function streamText(llm: LlmClient, req: LlmRequest, signal: AbortSignal): Promise<string> {
  let text = "";
  try {
    for await (const item of llm.stream(req)) {
      if (signal.aborted) break;
      if (item.type === "delta") text += item.text;
    }
  } catch (err) {
    if (signal.aborted) throw abortedError(signal);
    throw new BrainError("llm_error", `brain LLM request failed (${(err as Error)?.name ?? "error"})`, { cause: err });
  }
  if (signal.aborted) throw abortedError(signal);
  return text;
}

/**
 * Creates the LLM brain of the Stage-1 Director (`EngineDeps.brain`).
 * A wrapper around `llm` may append lines to the system message, such as the per-session canary marker (D-CM33);
 * the answer is parsed the same way.
 * @param caseFile The session's case; each decide() reads the case from its input, which carries the same case.
 * @param config Engine config: `brainModel` (required for a call) and `llmMode` (replay-miss detection).
 * @param llm Client from `createLlmClient` (live, replay or fake).
 * @returns The LlmDirector. decide() never throws synchronously; it rejects with BrainError `aborted`, `no_model`,
 *   `input`, `llm_error`, `empty`, `invalid_json`, `schema` or `replay_miss`; it never retries.
 */
export function createBrain(caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient): LlmDirector {
  void caseFile;
  return {
    /**
     * Decides what to propose for one student turn.
     * @param input Case, persona, state before this turn, heard history, utterance, turn number.
     * @param signal Aborted by the engine on timeout, a new student turn or session end.
     * @returns The parsed BrainDecision.
     */
    decide(input: BrainInput, signal: AbortSignal): Promise<BrainDecision> {
      if (signal.aborted) return Promise.reject(abortedError(signal));
      const model = config.brainModel;
      if (!model) return Promise.reject(new BrainError("no_model", "brainModel is not set (env BRAIN_MODEL)"));

      const run = async (): Promise<BrainDecision> => {
        let req: LlmRequest;
        try {
          req = buildRequest(input, model, signal);
        } catch (err) {
          throw new BrainError("input", `brain request could not be built (${(err as Error)?.name ?? "error"})`, {
            cause: err,
          });
        }
        const text = await streamText(llm, req, signal);
        if (text.trim() === "") throw new BrainError("empty", "brain returned no text");
        const decision = parseBrainDecision(text);
        if (decision.reason === "replay_miss" && (config.llmMode ?? DEFAULT_LLM_MODE) === "replay") {
          throw new BrainError("replay_miss", "replay has no labelled line for this utterance");
        }
        return decision;
      };

      return new Promise<BrainDecision>((resolve, reject) => {
        // Rejects at once on abort, whether or not the client honours the signal; a late result is ignored.
        const onAbort = (): void => reject(abortedError(signal));
        signal.addEventListener("abort", onAbort, { once: true });
        run()
          .then(resolve, reject)
          .finally(() => signal.removeEventListener("abort", onAbort));
      });
    },
  };
}
