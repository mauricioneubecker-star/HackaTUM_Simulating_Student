/**
 * SpeakerContext builder (T-CM2 S1.4a, brief §4.4 step 4; CONTRACTS §5 incl. 0.1.11 personaId, 0.1.13 stage,
 * 0.1.15 persona anchors). Only released wording goes in: never `truth`, labels, diagnoses or unreleased facts.
 */
import type {
  DialogueTurn,
  FactId,
  MvpFact,
  MvpPersona,
  PersonaProfile,
  SessionState,
  SpeakableFact,
  SpeakerContext,
  TurnPlan,
} from "@vip/shared";
import { orderLines } from "../speaker/orderLines.js";
import { askedNegatives } from "../speaker/askedNegatives.js";
import { spotlightStudent, STUDENT_SAID_RULE } from "../speaker/spotlight.js";
import { findAbbreviations } from "../eval/lexicon.js";
import { lieStanceFor } from "./lieStance.js";
import { wordingOf } from "./session.js";

/** Inputs of `buildSpeakerContext`. */
export interface SpeakerContextInput {
  persona: MvpPersona;
  profile: PersonaProfile;
  /** Effective facts (after persona overrides), by id. */
  facts: ReadonlyMap<FactId, MvpFact>;
  /** Case `pertinentNegatives`. */
  negatives: readonly string[];
  /** State before this turn's commit (stages = what was heard so far). */
  state: Readonly<SessionState>;
  /** This turn's plan (rapport and affect filled in). */
  plan: TurnPlan;
  /** Student utterance; undefined on the opening turn. */
  studentUtterance?: string;
  /** Max dialogue turns in `history`. */
  historyTurns: number;
  /** Guarded stage direction (brain), if any. */
  direction?: SpeakerContext["direction"];
  /** The session's canary marker (D-CM33 b, #49), if any. */
  canary?: string;
  /** #105: improvised non-medical details to keep consistent (`SpeakerContext.memory`). */
  memory?: string[];
  /** #105: the slow brain's directing note (`SpeakerContext.slowNote`). */
  slowNote?: string;
  /** #105: phrases to avoid (`SpeakerContext.avoidPhrases`). */
  avoidPhrases?: string[];
}

/**
 * Normalises text for phrase matching (#64): lowercase, letters/digits/spaces only, single spaces.
 * @param text Any text.
 * @returns Normalised text.
 */
export function normalizePhrase(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

/**
 * Normalised concatenation of what the patient actually said so far (committed `patientHeard`, truncated at
 * interruption), space-padded so a phrase can be matched on word boundaries (#64).
 * @param history Session history.
 * @returns E.g. " well there we are i am fine ".
 */
export function heardNormalised(history: readonly DialogueTurn[]): string {
  return ` ${history.filter((t) => t.role === "patient").map((t) => normalizePhrase(t.text)).join(" . ")} `;
}

/** Persona `do` lines starting with "mention" are once-lines (#64). */
const ONCE_LINE = /^\s*mention\b/i;

/**
 * Persona anchors (CONTRACTS §5 0.1.15; on the MVP types since case schema 0.2.4): set only when present.
 * @param persona Persona.
 * @param heardNorm Normalised text of all committed patient turns (see `heardNormalised`), padded with spaces.
 * @returns `examplePhrases` (minus those already heard, #64) (`personality.rules.examplePhrases`) / `innerMonologue` (top level) when non-empty.
 */
function anchorsOf(persona: MvpPersona, heardNorm: string): Pick<SpeakerContext, "examplePhrases" | "innerMonologue"> {
  const examples = (persona.personality.rules.examplePhrases ?? [])
    .filter((p) => p.trim() !== "")
    .filter((p) => !heardNorm.includes(` ${normalizePhrase(p)} `)); // #64: already heard, drop
  const monologue = persona.innerMonologue?.trim();
  return {
    ...(examples.length ? { examplePhrases: [...examples] } : {}),
    ...(monologue ? { innerMonologue: persona.innerMonologue } : {}),
  };
}

/**
 * Last heard dialogue turns, without the current student utterance (it travels in `studentUtterance`). #120: the
 * window start moves in blocks of `floor(max/2)` turns (start is a multiple of the step), so the prompt prefix stays
 * byte-stable for several exchanges and the provider can cache it; the window holds between `max - step + 1` and
 * `max` turns once the history exceeds `max`.
 * @param history Session history (may end with this turn's student line).
 * @param turn Current turn.
 * @param max Max number of turns (at most).
 * @returns Copies of the heard turns of the block window (never more than `max`).
 */
export function recentHistory(history: readonly DialogueTurn[], turn: number, max: number): DialogueTurn[] {
  const last = history[history.length - 1];
  const past = last && last.role === "student" && last.turn === turn ? history.slice(0, -1) : history;
  if (max <= 0) return [];
  const step = Math.max(1, Math.floor(max / 2));
  const start = past.length <= max ? 0 : Math.ceil((past.length - max) / step) * step;
  return past.slice(start).map((t) => ({ ...t }));
}

/**
 * The turn's spoken orders as the Speaker sees them (#135, CONTRACTS §5 0.2.3): an X-ray / MRI order without a
 * region gets `needsRegion: true` (the patient asks back which body part), unless the student did name a body part
 * that is no `ImagingRegion` (`regionUnknown`, §5 0.2.4): asking "of what?" again could never complete that order,
 * so it counts as placed and is acknowledged. Deterministic, from the guarded plan only.
 * @param plan This turn's plan.
 * @returns `SpeakerContext.orders`, or undefined when the plan has no order (the field is set only when non-empty).
 */
export function speakerOrders(plan: Pick<TurnPlan, "orders">): SpeakerContext["orders"] {
  if (!plan.orders?.length) return undefined;
  return plan.orders.map((o) => {
    const imaging = o.method === "xray" || o.method === "mri";
    return {
      method: o.method,
      ...(imaging && o.region ? { region: o.region } : {}),
      ...(imaging && !o.region && !o.regionUnknown ? { needsRegion: true as const } : {}),
    };
  });
}

/**
 * The plan without its spoken orders (#135, kill switch `EngineConfig.orderSpeech === false`, §5 0.2.4).
 * @param plan This turn's plan.
 * @returns The same plan when it has no `orders`, else a copy without the field.
 */
export function withoutOrders(plan: TurnPlan): TurnPlan {
  if (!("orders" in plan)) return plan;
  const { orders: _orders, ...rest } = plan;
  return rest;
}

/**
 * The persona's fixed baseline dimensions (#166, D-CM63): never a decay target or slow-brain anchor.
 * @param profile Persona profile.
 * @returns The five dimensions of `profile.baselineAffect`.
 */
function baselineDims(profile: PersonaProfile): NonNullable<SpeakerContext["baselineAffect"]> {
  const b = profile.baselineAffect;
  return { anxiety: b.anxiety, irritation: b.irritation, sadness: b.sadness, pain: b.pain, embarrassment: b.embarrassment };
}

/**
 * Build the SpeakerContext for one turn.
 * @param input Persona, profile, facts, state, plan, utterance, history size, direction.
 * @returns The context; contains only released wording.
 */
export function buildSpeakerContext(input: SpeakerContextInput): SpeakerContext {
  const { persona, profile, facts, state, plan } = input;
  const factsNow: SpeakableFact[] = plan.releases.map((r) => ({
    id: r.id,
    say: r.say,
    ...(r.cue ? { cue: r.cue } : {}),
    stage: r.toStage,
  }));
  const factsSaid: SpeakableFact[] = [];
  for (const [id, fs] of Object.entries(state.facts) as [FactId, SessionState["facts"][FactId]][]) {
    const fact = facts.get(id);
    if (!fact || fs.stage === "hidden") continue;
    factsSaid.push({ id, say: wordingOf(fact, fs.stage, fs.contradictionIndex), stage: fs.stage });
  }
  const iceSaid = persona.ice.filter((i) => state.ice[i.id]?.released).map((i) => i.text);
  const isOpening = plan.turn === 0;
  const heardNorm = heardNormalised(state.history);
  const spokeBefore = state.history.some((t) => t.role === "patient" && t.text.trim() !== "");
  const lieStance = lieStanceFor(facts, state, plan, input.studentUtterance);
  const orders = speakerOrders(plan); // #135
  const unclearTerms = input.studentUtterance ? findAbbreviations(input.studentUtterance) : []; // #184
  return {
    personaId: persona.id,
    ...(input.canary ? { canary: input.canary } : {}),
    person: persona.person,
    styleRules: [...profile.styleRules],
    rules: {
      do: persona.personality.rules.do.filter((line) => !(spokeBefore && ONCE_LINE.test(line))), // #64: once-lines
      never: [...persona.personality.rules.never, ...(persona.never ?? [])],
    },
    maxSentences: profile.maxSentences,
    allowedTags: [...profile.voice.allowedTags],
    mood: persona.mood,
    ...anchorsOf(persona, heardNorm),
    affect: {
      label: plan.affect.label,
      intensity: plan.affect.intensity,
      anxiety: plan.affect.anxiety,
      irritation: plan.affect.irritation,
      sadness: plan.affect.sadness,
      pain: plan.affect.pain,
      embarrassment: plan.affect.embarrassment,
    },
    baselineAffect: baselineDims(profile), // #166: the feeling line is relative to the persona's usual self
    rapport: plan.rapport,
    isOpening,
    ...(isOpening ? { opener: persona.opener } : {}),
    ...(input.studentUtterance !== undefined ? { studentUtterance: input.studentUtterance } : {}),
    history: recentHistory(state.history, plan.turn, input.historyTurns),
    factsNow,
    factsSaid,
    iceNow: plan.iceReleases.map((r) => ({ id: r.id, text: r.text })),
    iceSaid,
    negatives: [...input.negatives],
    deflections: plan.deflections.map((d) => ({ ...d })),
    ...(plan.end ? { end: { ...plan.end } } : {}),
    ...(input.direction ? { direction: { ...input.direction } } : {}),
    ...(lieStance ? { lieStance } : {}),
    ...(orders ? { orders } : {}),
    ...(unclearTerms.length ? { unclearTerms } : {}),
    ...(input.memory?.length ? { memory: [...input.memory] } : {}),
    ...(input.slowNote ? { slowNote: input.slowNote } : {}),
    ...(input.avoidPhrases?.length ? { avoidPhrases: [...input.avoidPhrases] } : {}),
  };
}

/**
 * Stand-in for `EngineDeps.renderSpeakerPrompt` (external speaker, brief §4.4): a plain dump of the context's
 * wording. Same leak rule: nothing beyond the SpeakerContext.
 * @param ctx Speaker context.
 * @returns Instruction text.
 */
export function plainSpeakerPrompt(ctx: SpeakerContext): string {
  const lines = [
    `You are ${ctx.person.name}, ${ctx.person.age}, a patient. ${ctx.person.biography}`,
    `Mood: ${ctx.mood}. Answer in at most ${ctx.maxSentences} short sentences, in lay language.`,
    STUDENT_SAID_RULE.slice(2), // spotlighting (D-CM33 a, #49)
  ];
  if (ctx.isOpening && ctx.opener) lines.push(`Start with: ${ctx.opener}`);
  if (ctx.studentUtterance !== undefined) lines.push(`The doctor says: ${spotlightStudent(ctx.studentUtterance)}`);
  for (const f of ctx.factsNow) lines.push(`Say: ${f.say}${f.cue ? ` (${f.cue})` : ""}`);
  for (const i of ctx.iceNow) lines.push(`Mention: ${i.text}`);
  if (ctx.factsSaid.length) lines.push(`Already said: ${ctx.factsSaid.map((f) => f.say).join(" ")}`);
  if (ctx.deflections.some((d) => d.reason === "cap")) {
    lines.push("You answer one thing at a time: for the rest of the question, say you'll come to it next (never refuse or deny it)."); // #181
  }
  if (ctx.deflections.some((d) => d.reason !== "cap")) {
    lines.push("For anything else, say you haven't noticed it or would rather not say.");
  }
  const requestedNegatives = askedNegatives(ctx);
  if (requestedNegatives.length) {
    lines.push("Asked negatives: answer these directly alongside the released facts; keep qualifiers, never hedge these denials:", ...requestedNegatives);
  }
  if (ctx.negatives.length) lines.push(`You do not have (background only; deny only the Asked negatives this turn): ${ctx.negatives.join(", ")}.`);
  lines.push(...orderLines(ctx)); // #135
  if (ctx.end) lines.push(`End with: ${ctx.end.exitLine}`);
  return lines.join("\n");
}
