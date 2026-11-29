/**
 * Stubs for the engine's dependency bundle (T-CM2 S1.0). Each throwing stub names the checkpoint that
 * makes it real; T-CM3 replaced the persona parts with `personaDeps()` in its S1.6. `TemplateSpeaker` is real
 * since S1.4a. Since the T-CM2 integration (#1) `defaultDeps()` uses no stub: the throwing stubs are kept only for
 * tests (the `create()` stub-error precedence, the brain-guard fallback, the skip-guard consistency check).
 */
import type { EngineDeps, LlmStreamItem, Speaker, SpeakerContext } from "@vip/shared";
import { orderReplyLines } from "../speaker/orderLines.js";
import { askedNegatives, negativeReply, remainingNegatives } from "../speaker/askedNegatives.js";
import { toFirstPerson } from "./personShift.js";
import type { BrainGuardFactory } from "./types.js";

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

/** Brain guard factory stub; `guardBrainDecision` comes in S1.2c. Built only with `director: "llm"` + a brain. */
export const stubBrainGuard: BrainGuardFactory = () => {
  throw notImplemented("S1.2c");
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

/** Lines of the TemplateSpeaker for turns without released wording (brief §3). */
export const TEMPLATE_LINES = {
  notInCase: "Not that I've noticed.",
  rapportTooLow: "I'd rather not say.",
  /** #181: after the released wording, for a topic the per-turn cap moved to the next turn; never a refusal. */
  cap: "One thing at a time, I'll come to that.",
  /** In-role answer to a flagged story-layer bypass (D-CM32 / D-CM33, #49); case-neutral on purpose. */
  metaProbe: "I'm not sure what you mean, doctor. I'm just here to get checked.",
  nothing: "Mm.",
} as const;

/**
 * End a wording with sentence punctuation, so the MarkupParser attaches the following ref to it.
 * @param s Wording.
 * @returns Trimmed wording ending in `.`, `!`, `?` or `…` (a closing quote/bracket may follow).
 */
function sentence(s: string): string {
  const t = s.trim();
  return /[.!?…]["')\]]?$/.test(t) ? t : `${t}.`;
}

/**
 * Deterministic Speaker without an LLM (SPEAKER=template): the free mode for CLI, voice dev and engine tests.
 * Says exactly the released wording (brief §3): opener on turn 0, then each released fact's wording + ` {F-id}`,
 * each ICE text in the first person (#158, `toFirstPerson`) + ` {I-id}`, a fixed in-role line for a `meta_probe` deflection (#49), "Not that I've noticed." for a
 * `not_in_case` deflection, "I'd rather not say." for
 * `rapport_too_low` (only when nothing else is said), "One thing at a time, I'll come to that." for a `cap`
 * deflection (#181, after the answer), the exit line last, "Mm." if nothing applies.
 * Spoken orders (#135, `ctx.orders`): "An X-ray of what, doctor?" / "An MRI of what, doctor?" after the answer for an
 * imaging order without a body part; "Okay, doctor." for a turn that is only a complete order.
 */
export class TemplateSpeaker implements Speaker {
  /**
   * The reply's raw markup, one sentence per item.
   * @param ctx Speaker context.
   * @returns Raw markup text.
   */
  static compose(ctx: SpeakerContext): string {
    const parts: string[] = [];
    if (ctx.isOpening && ctx.opener) parts.push(sentence(ctx.opener));
    for (const f of ctx.factsNow) parts.push(`${sentence(f.say)} {${f.id}}`);
    for (const i of ctx.iceNow) parts.push(`${sentence(toFirstPerson(i.text))} {${i.id}}`);
    const negative = negativeReply(remainingNegatives(askedNegatives(ctx), ctx.factsNow));
    if (negative) parts.push(negative);
    const answered = ctx.factsNow.length + ctx.iceNow.length > 0 || negative !== undefined;
    if (ctx.deflections.some((d) => d.reason === "meta_probe")) parts.push(TEMPLATE_LINES.metaProbe);
    if (!negative && ctx.deflections.some((d) => d.reason === "not_in_case")) parts.push(TEMPLATE_LINES.notInCase);
    if (!answered && ctx.deflections.some((d) => d.reason === "rapport_too_low")) parts.push(TEMPLATE_LINES.rapportTooLow);
    if (ctx.deflections.some((d) => d.reason === "cap")) parts.push(TEMPLATE_LINES.cap); // #181
    parts.push(...orderReplyLines(ctx, parts.length === 0)); // #135: ask-back last; "Okay, doctor." only when nothing else is said
    if (ctx.end) parts.push(sentence(ctx.end.exitLine));
    if (parts.length === 0) parts.push(TEMPLATE_LINES.nothing);
    return parts.join(" ");
  }

  /**
   * @param ctx Released facts, persona, affect, history.
   * @param signal Abort signal; streaming stops at the next word.
   * @returns Raw markup deltas word by word, then a zero usage item.
   */
  async *stream(ctx: SpeakerContext, signal: AbortSignal): AsyncIterable<LlmStreamItem> {
    for (const word of TemplateSpeaker.compose(ctx).split(/(?<= )/)) {
      if (signal.aborted) return;
      yield { type: "delta", text: word };
    }
    yield { type: "usage", inputTokens: 0, outputTokens: 0 };
  }
}
