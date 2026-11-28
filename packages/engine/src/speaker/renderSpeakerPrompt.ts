import type { SpeakerContext } from "@vip/shared";
import { personaReminderLines, personaRuleLines, turnLines } from "./prompt.js";

/**
 * Renders one instruction string for a speech-to-speech model (pipeline A): persona, rules, released lay wording,
 * deflections, direction and history, without markup rules, ids or tags. Contains nothing beyond the context.
 * @param ctx Speaker context for this turn.
 * @returns Instruction text.
 */
export function renderSpeakerPrompt(ctx: SpeakerContext): string {
  const lines = personaRuleLines(ctx);
  lines.push("", "Speak naturally, as a person would; do not read out lists or labels.");
  if (ctx.history.length) {
    lines.push("", "Conversation so far:");
    for (const t of ctx.history) lines.push(`${t.role === "student" ? "Doctor" : "You"}: ${t.text}`);
  }
  lines.push("", ...turnLines(ctx, false), ...personaReminderLines(ctx));
  return lines.join("\n");
}
