/**
 * T-CM11 S1.3: the LlmDirector. One LlmClient call per student turn with `config.brainModel`; the streamed text is
 * parsed into a BrainDecision. Every failure rejects with a BrainError (the engine then runs the rule Director);
 * a partial or empty decision is never returned. The engine owns the timeout: it aborts the signal.
 * #83 lever 3: with early resolve on (env `BRAIN_EARLY_RESOLVE`, default on; never in replay mode) the decision is
 * returned as soon as the top-level `reason` key starts (`early.ts`); the rest of the stream is drained in the
 * background so the call's usage is still recorded. A prefix that does not parse falls back to the full text.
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
import {
  BRAIN_EARLY_EVENT,
  BRAIN_EARLY_MISMATCH,
  earlyDecisionText,
  earlyMismatch,
  earlyResolveFromEnv,
} from "./early.js";
import { buildBrainMessages } from "./prompt.js";
import { BrainError, parseBrainDecision } from "./schema.js";

/** Max characters of `BrainDecision.raw` (#120). */
export const BRAIN_RAW_MAX_CHARS = 1500;

/**
 * Attaches the raw answer text to a decision (#120).
 * @param decision Parsed decision.
 * @param text Answer text seen so far.
 * @returns The decision with `raw` set (cut to {@link BRAIN_RAW_MAX_CHARS}).
 */
function withRaw(decision: BrainDecision, text: string): BrainDecision {
  return { ...decision, raw: text.slice(0, BRAIN_RAW_MAX_CHARS) };
}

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
 * @param reasoning Optional effort override (`config.brainReasoning`, #105); unset keeps the model default.
 * @returns The request.
 */
function buildRequest(input: BrainInput, model: string, signal: AbortSignal, reasoning?: LlmRequest["reasoning"]): LlmRequest {
  const params = modelParams(model, reasoning);
  return {
    model,
    messages: buildBrainMessages(input),
    maxTokens: BRAIN_MAX_TOKENS,
    ...params,
    cacheKey: `vip:${input.caseFile.caseId}:${input.personaId}:brain`, // #120
    ...(params.temperature !== undefined ? { temperature: BRAIN_TEMPERATURE } : {}),
    signal,
    meta: { kind: "brain", personaId: input.personaId, brain: input },
  };
}

/**
 * Compares an early decision with the full parse of the drained answer and reports a disagreement.
 * @param early The decision returned early.
 * @param text The complete answer text (may be cut short by an abort: then it does not parse and nothing is said).
 * @param onMismatch Sink for `brain_early_mismatch:<keys>`.
 */
function checkEarly(early: BrainDecision, text: string, onMismatch: (event: string) => void): void {
  let full: BrainDecision;
  try {
    full = parseBrainDecision(text);
  } catch {
    return;
  }
  const keys = earlyMismatch(early, full);
  if (keys.length) onMismatch(`${BRAIN_EARLY_MISMATCH}${keys.join(",")}`);
}

/** What {@link streamDecision} produced: the full text, or a decision resolved early from a prefix. */
type StreamOutcome = { text: string } | { text: string; early: BrainDecision };

/**
 * Streams the request and returns the concatenated text, or, with `early`, the decision parsed from the first
 * qualifying prefix (`earlyDecisionText`); after an early result the stream keeps draining (its errors and the
 * caller's abort are ignored then) so the usage item still reaches the usage recorder.
 * @param llm Client.
 * @param req Request (carries the signal the client sees).
 * @param signal The caller's abort signal of this call.
 * @param early Whether to try the early resolve.
 * @param onMismatch Called after the drain when the full answer disagrees with the early decision (keys after
 *   `reason`, out of the prompted order); the turn has already used the early decision, so this is telemetry only.
 * @returns The outcome.
 * @throws {BrainError} `aborted` when the signal aborted before a result (the client may end silently);
 *   `llm_error` when the client throws first (the cause is kept; its message is left out because provider errors
 *   can quote a masked key).
 */
function streamDecision(
  llm: LlmClient,
  req: LlmRequest,
  signal: AbortSignal,
  early: boolean,
  onMismatch: (event: string) => void,
): Promise<StreamOutcome> {
  return new Promise<StreamOutcome>((resolve, reject) => {
    let text = "";
    let settled = false;
    let earlyDecision: BrainDecision | undefined;
    let tried = false;
    const consume = async (): Promise<void> => {
      try {
        for await (const item of llm.stream(req)) {
          if (!settled && signal.aborted) break;
          if (item.type !== "delta") continue;
          text += item.text;
          if (!early || tried || settled) continue;
          const prefix = earlyDecisionText(text);
          if (prefix === undefined) continue;
          tried = true; // one attempt: later deltas give the same prefix
          let decision: BrainDecision;
          try {
            decision = parseBrainDecision(prefix);
          } catch {
            continue; // malformed prefix: wait for the full text
          }
          settled = true;
          earlyDecision = decision;
          resolve({ text, early: withRaw({ ...decision, events: [...(decision.events ?? []), BRAIN_EARLY_EVENT] }, text),
          });
        }
      } catch (err) {
        if (settled) return;
        if (signal.aborted) throw abortedError(signal);
        throw new BrainError("llm_error", `brain LLM request failed (${(err as Error)?.name ?? "error"})`, { cause: err });
      }
      if (earlyDecision) {
        checkEarly(earlyDecision, text, onMismatch);
        return;
      }
      if (signal.aborted) throw abortedError(signal);
      resolve({ text });
    };
    consume().catch((err: unknown) => {
      if (!settled) reject(err);
    });
  });
}

/** Options of {@link createBrain}. */
export interface CreateBrainOptions {
  /** #83: resolve on the JSON prefix before `reason` (default: env `BRAIN_EARLY_RESOLVE`, on; off in replay mode). */
  earlyResolve?: boolean;
  /** #83: receives `brain_early_mismatch:<keys>` after the drain (default: console.warn). */
  onEarlyMismatch?: (event: string) => void;
}

/**
 * Creates the LLM brain of the Stage-1 Director (`EngineDeps.brain`).
 * A wrapper around `llm` may append lines to the system message, such as the per-session canary marker (D-CM33);
 * the answer is parsed the same way.
 * @param caseFile The session's case; each decide() reads the case from its input, which carries the same case.
 * @param config Engine config: `brainModel` (required for a call) and `llmMode` (replay-miss detection).
 * @param llm Client from `createLlmClient` (live, replay or fake).
 * @param opts `earlyResolve` (#83; default env `BRAIN_EARLY_RESOLVE`, on) and the mismatch sink.
 * @returns The LlmDirector. decide() never throws synchronously; it rejects with BrainError `aborted`, `no_model`,
 *   `input`, `llm_error`, `empty`, `invalid_json`, `schema` or `replay_miss`; it never retries.
 */
export function createBrain(
  caseFile: MvpCaseFile,
  config: EngineConfig,
  llm: LlmClient,
  opts: CreateBrainOptions = {},
): LlmDirector {
  void caseFile;
  // Replay answers come whole and carry the `replay_miss` marker in `reason`: always read them to the end.
  const early =
    (opts.earlyResolve ?? earlyResolveFromEnv(process.env)) && (config.llmMode ?? DEFAULT_LLM_MODE) !== "replay";
  const onMismatch = opts.onEarlyMismatch ?? ((e: string) => console.warn(`[vip] ${e}`));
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
        // With early resolve the client gets its own signal: it follows the caller's until a result exists, then
        // the stream may finish (a few tokens of `reason`) so its usage is recorded.
        const inner = early ? new AbortController() : undefined;
        const follow = (): void => inner?.abort(signal.reason);
        let req: LlmRequest;
        try {
          req = buildRequest(input, model, inner?.signal ?? signal, config.brainReasoning);
        } catch (err) {
          throw new BrainError("input", `brain request could not be built (${(err as Error)?.name ?? "error"})`, {
            cause: err,
          });
        }
        if (inner) signal.addEventListener("abort", follow, { once: true });
        let outcome: StreamOutcome;
        try {
          outcome = await streamDecision(llm, req, signal, early, onMismatch);
        } finally {
          signal.removeEventListener("abort", follow);
        }
        if ("early" in outcome) return outcome.early;
        const { text } = outcome;
        if (text.trim() === "") throw new BrainError("empty", "brain returned no text");
        const decision = withRaw(parseBrainDecision(text), text);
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
