/**
 * #135 (T-LM9, D-LM4 / D-CM53), step A2: what the patient says when the doctor orders a test by speaking
 * (`SpeakerContext.orders`, CONTRACTS §5 0.1.39). All wording lives here:
 *
 *  - {@link orderLines}: the per-turn instruction for an LLM speaker, called from one place in `prompt.ts`
 *    (`turnLines`, so the chat actor and the realtime prompt of `renderSpeakerPrompt` both get it) and from the plain
 *    stand-in prompt (`engine/context.ts`);
 *  - {@link orderReplyLines}: the fixed lines of the free speakers (template speaker, replay actor);
 *  - {@link askBackMethods}: reads a fixed ask-back line again (replay brain: is an ask-back pending?).
 *
 * An X-ray / MRI order without a body part (`needsRegion`) places nothing: the patient asks back in one short lay
 * question and never names or guesses a body part. A complete order gets a brief acknowledgement and never a word
 * about a result. A turn without orders gets no line at all, so its prompt is byte-identical to before.
 */
import type { DiagnosticMethod, SpeakerContext } from "@vip/shared";

/** The methods that need a body part. */
type ImagingMethod = Extract<DiagnosticMethod, "xray" | "mri">;

/** How the patient names an imaging test, with its article ("an X-ray"). */
export const IMAGING_WORDS: Readonly<Record<ImagingMethod, string>> = { xray: "an X-ray", mri: "an MRI" };

/** The free speakers' line for a turn that is only a complete order. */
export const ORDER_ACK_LINE = "Okay, doctor.";

/**
 * The fixed ask-back question of the free speakers; also the example in the LLM speaker's instruction.
 * @param method `xray` or `mri`.
 * @returns "An X-ray of what, doctor?" / "An MRI of what, doctor?".
 */
export function askBackLine(method: ImagingMethod): string {
  const words = IMAGING_WORDS[method];
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} of what, doctor?`;
}

/**
 * The imaging methods of this turn's orders that lack a body part, each once, in the order heard.
 * @param ctx Speaker context.
 * @returns E.g. `["xray"]`; empty without such an order.
 */
function needsRegionMethods(ctx: Pick<SpeakerContext, "orders">): ImagingMethod[] {
  const out: ImagingMethod[] = [];
  for (const o of ctx.orders ?? []) {
    if (o.needsRegion && (o.method === "xray" || o.method === "mri") && !out.includes(o.method)) out.push(o.method);
  }
  return out;
}

/**
 * Per-turn instruction lines for the orders the doctor placed by speaking this turn.
 * @param ctx Speaker context.
 * @returns One line per imaging order without a body part (ask back) and one line when a complete order was placed
 *   (acknowledge); empty when the turn has no order.
 */
export function orderLines(ctx: Pick<SpeakerContext, "orders">): string[] {
  if (!ctx.orders?.length) return [];
  const out: string[] = [];
  for (const method of needsRegionMethods(ctx)) {
    out.push(
      `The doctor wants ${IMAGING_WORDS[method]} but did not say which part of your body. Answer anything else the doctor asked first, then ask back in one short lay question, like "${askBackLine(method)}". Do not name or guess a body part.`,
    );
  }
  if (ctx.orders.some((o) => !o.needsRegion)) {
    out.push(
      `The doctor is arranging a test. Acknowledge it briefly in lay words, like "${ORDER_ACK_LINE}" Never guess, describe or ask about a result.`,
    );
  }
  return out;
}

/**
 * The fixed lines a free speaker (template speaker, replay actor) says for this turn's orders.
 * @param ctx Speaker context.
 * @param nothingElse True when the reply has no other part so far (no opener, fact, ICE item or deflection).
 * @returns The ask-back question per imaging order without a body part; else "Okay, doctor." when a complete order
 *   is all there is to react to (`nothingElse`); else nothing.
 */
export function orderReplyLines(ctx: Pick<SpeakerContext, "orders">, nothingElse: boolean): string[] {
  if (!ctx.orders?.length) return [];
  const askBacks = needsRegionMethods(ctx).map(askBackLine);
  if (askBacks.length) return askBacks;
  return nothingElse ? [ORDER_ACK_LINE] : [];
}

/**
 * Which imaging tests a patient line asks back for, read from the fixed wording of {@link askBackLine}. Only the free
 * speakers say exactly that, so this is for the replay brain (an LLM speaker words the question freely).
 * @param patientText What the patient said (as heard).
 * @returns E.g. `["xray"]` for "… An X-ray of what, doctor?"; empty when the line holds no ask-back.
 */
export function askBackMethods(patientText: string): ImagingMethod[] {
  return (Object.keys(IMAGING_WORDS) as ImagingMethod[]).filter((m) => patientText.includes(askBackLine(m)));
}
