/**
 * #205 (MN): the "scripted student". A deterministic student script derived from any case file and persona, modelled
 * on the hand-written showcase demo (docs/build/demo-showcase.md): greeting and open question, specific questions for
 * the key facts, empathy that builds rapport, a probe of the lie topic and the catch of the lie, the ICE concern, the
 * rapport-gated fact, a diagnostic order, reassurance and the closing line. Tutor tool: the text is plain student
 * speech; `purpose` and `targets` are tutor labels and never reach the student view. No randomness, no I/O, no LLM.
 */
import type { MvpCaseFile, MvpFact, PersonaId, QuestionTopic, ScriptedStudent, ScriptedStudentLine, Trigger } from "@vip/shared";
import { IMAGING_REGIONS } from "@vip/shared";
import {
  effectiveFacts,
  getPersona,
  parseTrigger,
  rapportGateOfFact,
  rapportGateOfIce,
  topicsOfFact,
} from "../director/caseView.js";

/** Fixed lay phrase per topic, written so the RuleAnalyzer lexicon reads each one as that topic (tested). */
export const TOPIC_PHRASES: Readonly<Record<QuestionTopic, string>> = Object.freeze({
  chief_complaint: "What brings you in today?",
  pain_site: "Where exactly do you feel it?",
  pain_character: "What does it feel like?",
  pain_radiation: "Does it spread anywhere else, like your arm or your jaw?",
  pain_severity: "How bad is it, on a scale from zero to ten?",
  onset: "When did this first start?",
  timing: "How often does it happen, and is it getting worse?",
  duration: "How long does it last each time?",
  triggers: "What makes it worse?",
  cold_exposure: "Does cold weather make any difference?",
  relief: "Does anything help it?",
  associated_symptoms: "Do you get any other symptoms along with it?",
  breathing: "Do you get short of breath?",
  cough: "Have you had a cough?",
  fever: "Have you had a fever or chills?",
  weight: "Have you noticed any change in your weight?",
  appetite: "How has your appetite been?",
  bowel: "Any changes in your bowel habits?",
  urination: "Have you noticed any change when you pass urine?",
  sleep: "How have you been sleeping?",
  medication: "Do you take any medication or painkillers for it?",
  allergies: "Do you have any allergies?",
  past_history: "Do you have any other medical problems or health conditions?",
  surgery: "Have you ever had an operation?",
  family_history: "Does anything like this run in your family?",
  smoking: "Do you smoke?",
  alcohol: "How much alcohol do you drink?",
  drugs: "Do you use any recreational drugs?",
  diet: "What does your diet look like?",
  exercise: "Do you exercise regularly?",
  occupation: "What do you do for a living, and how is all of this affecting your work?",
  living_situation: "Who do you live with at home?",
  travel: "Have you travelled abroad recently?",
  sexual_history: "Are you sexually active?",
  stress: "Are you under a lot of stress at the moment?",
  feelings: "How are you feeling about all of this?",
  ideas: "What do you think might be causing it?",
  concerns: "Is there anything you're worried this might be?",
  expectations: "What are you hoping we can do for you today?",
});

/** Fixed phrases of the non-topic lines. */
export const SCRIPT_PHRASES = Object.freeze({
  opener: "Hi, I'm Alex, one of the medical students. What brings you in today?",
  empathy: "That sounds really exhausting. I'm sorry you've been dealing with this for so long.",
  empathyShort: "I can imagine that's frightening.",
  empathyConcern: "Thank you for telling me. That must be hard to talk about.",
  warmUp: "That sounds really hard. I'm sorry you're going through this.",
  warmUp2: "I understand, that must be really difficult for you.",
  reassureCatch: "It's okay, nobody is judging you here.",
  medicationList: "Could you list all the tablets you take, and how often you take them?",
  discrepancyTail: "But earlier you said something different, and it doesn't add up. Please be honest with me.",
  reassurance: "Don't worry, we're going to find out what is going on, and we can help with this.",
  closing: "Thank you, that's all for now.",
});

/** Max lines of a script. */
export const SCRIPT_MAX_LINES = 14;

/** Region wording of an imaging order. */
const REGION_WORDS: Readonly<Record<(typeof IMAGING_REGIONS)[number], string>> = {
  chest: "chest",
  head: "head",
  hand: "hand",
  knee: "knee",
  lumbar_spine: "lower back",
};

/**
 * The order line for one indication.
 * @param method Method.
 * @param region Region for imaging.
 * @returns Student speech.
 */
function orderPhrase(method: "xray" | "mri" | "labs" | "ecg", region: (typeof IMAGING_REGIONS)[number] | undefined): string {
  if (method === "ecg") return "Let's get an ECG.";
  if (method === "labs") return "I would like to order some bloods.";
  const w = region ? REGION_WORDS[region] : undefined;
  if (method === "xray") return w ? `Let's get a ${w} X-ray.` : "Let's get an X-ray.";
  return w ? `I'd like to get an MRI of your ${w}.` : "I'd like to get an MRI.";
}

/** Topics the open question already covers (the opener's free release). */
const OPENER_TOPICS: ReadonlySet<QuestionTopic> = new Set(["chief_complaint", "pain_site", "pain_character"]);

/** Accumulates lines and numbers them. */
class Builder {
  readonly lines: ScriptedStudentLine[] = [];
  readonly asked = new Set<QuestionTopic>(OPENER_TOPICS);
  add(text: string, purpose: string, targets?: string[]): void {
    this.lines.push({ n: this.lines.length + 1, text, purpose, ...(targets && targets.length > 0 ? { targets } : {}) });
  }
  get size(): number {
    return this.lines.length;
  }
}

/**
 * First not-yet-asked topic of a fact that has a phrase and is not part of the opener.
 * @param topics Topics of the item.
 * @param asked Topics already asked.
 * @returns A topic or undefined.
 */
function nextTopic(topics: readonly QuestionTopic[], asked: ReadonlySet<QuestionTopic>): QuestionTopic | undefined {
  return topics.find((t) => !asked.has(t) && t !== "chief_complaint" && t !== "feelings" && t !== "ideas" && t !== "concerns" && t !== "expectations");
}

/**
 * Student-side lines that catch an untruth, from its trigger list.
 * @param fact The untruth fact (effective).
 * @param triggers Its caught/clarified/resolved triggers.
 * @returns How to catch it: the line text (without the reassurance prefix) and a warm-only flag.
 */
function catchLine(fact: MvpFact, triggers: readonly Trigger[]): { text: string; viaEmpathy: boolean } {
  const parsed = triggers.map((t) => parseTrigger(t));
  const topics = topicsOfFact(fact);
  if (parsed.some((p) => p.kind === "act" && p.act === "asks_medication_list") && topics.includes("medication")) {
    return { text: SCRIPT_PHRASES.medicationList, viaEmpathy: false };
  }
  if (parsed.some((p) => p.kind === "act" && p.act === "points_out_discrepancy")) {
    const topic = nextTopic(topics, new Set()) ?? topics[0];
    return { text: `${topic ? `${TOPIC_PHRASES[topic]} ` : ""}${SCRIPT_PHRASES.discrepancyTail}`, viaEmpathy: false };
  }
  const follow = parsed.find((p) => p.kind === "follow_up");
  if (follow?.kind === "follow_up") return { text: `Are you sure about that? ${TOPIC_PHRASES[follow.topic]}`, viaEmpathy: false };
  if (parsed.some((p) => p.kind === "act" && p.act === "asks_medication_list")) {
    return { text: SCRIPT_PHRASES.medicationList, viaEmpathy: false };
  }
  return { text: SCRIPT_PHRASES.empathyConcern, viaEmpathy: true };
}

/**
 * Highest rapport gate among triggers (0 when none).
 * @param triggers Triggers.
 * @returns Threshold.
 */
function gateOf(triggers: readonly Trigger[]): number {
  let g = 0;
  for (const t of triggers) {
    const p = parseTrigger(t);
    if (p.kind === "rapport") g = Math.max(g, p.threshold);
  }
  return g;
}

/**
 * Build the scripted student for a case and persona.
 * @param caseFile A valid case (authored, generated or variant).
 * @param personaId One of its personas.
 * @returns 10 to 14 lines ending on the closing line.
 * @throws If the persona does not exist.
 */
export function buildScriptedStudent(caseFile: MvpCaseFile, personaId: PersonaId): ScriptedStudent {
  const persona = getPersona(caseFile, personaId);
  const facts = effectiveFacts(caseFile, personaId);
  const b = new Builder();
  const rapportStart = persona.personality.behaviour.rapportStart;

  const openTargets = facts.filter((f) => f.reveal === "open_question" || topicsOfFact(f).some((t) => OPENER_TOPICS.has(t))).map((f) => f.id);
  const openIce = persona.ice.filter((i) => i.reveal === "open_question" || i.reveal === "spontaneous").map((i) => i.id);
  b.add(SCRIPT_PHRASES.opener, "free release", [...openTargets, ...openIce]);

  const gatedFact = (f: MvpFact): boolean => rapportGateOfFact(f) !== undefined;
  const untruthFact = facts.find((f) => f.untruth?.kind === "lie") ?? facts.find((f) => f.untruth !== undefined);
  const concern = persona.ice.find((i) => i.type === "concern");
  const untruthTriggers: Trigger[] = untruthFact
    ? untruthFact.untruth!.kind === "lie"
      ? untruthFact.untruth!.caughtWhen
      : untruthFact.untruth!.kind === "honest_error"
        ? untruthFact.untruth!.clarifiedWhen
        : untruthFact.untruth!.resolvedWhen
    : [];
  const maxGate = Math.max(
    gateOf(untruthTriggers),
    concern ? (rapportGateOfIce(concern) ?? 0) : 0,
    ...facts.filter(gatedFact).map((f) => rapportGateOfFact(f) ?? 0),
  );
  const untruthTopic = untruthFact ? nextTopic(topicsOfFact(untruthFact), new Set()) : undefined;

  // Specific questions: key, ungated facts first, then risk factors, within the budget.
  const ind = caseFile.medical.diagnostics.indications ?? [];
  const pick = ind.find((i) => i.level === "must") ?? ind.find((i) => i.level === "plausible");
  const hasGated = facts.some((f) => gatedFact(f) && f.untruth === undefined);
  // opener, reassurance and closing; the lie block (probe, empathy, up to two more); concern; gated fact; order.
  const catchGate0 = gateOf(untruthTriggers);
  // Warm lines before the catch: about one per 0.08 of rapport the gate asks for beyond the start, at least one.
  const warmLines = Math.min(4, Math.max(1, Math.ceil((Math.max(catchGate0, maxGate - 0.05) - rapportStart - 0.05) / 0.08)));
  const fixed = 3 + (untruthFact && untruthTopic ? 2 + warmLines : 1) + (concern ? 1 : 0) + (hasGated ? 1 : 0) + (pick ? 1 : 0);
  const budget = Math.max(2, Math.min(6, SCRIPT_MAX_LINES - fixed));
  const candidates = (rel: MvpFact["relevance"]): MvpFact[] =>
    facts.filter((f) => f.relevance === rel && !gatedFact(f) && f.untruth === undefined && f.id !== untruthFact?.id);
  const specifics: { topic: QuestionTopic; fact: MvpFact }[] = [];
  const asked = b.asked;
  for (const f of [...candidates("key"), ...candidates("risk_factor")]) {
    if (specifics.length >= budget) break;
    const fTopics = topicsOfFact(f);
    if (fTopics.some((t) => asked.has(t) && !OPENER_TOPICS.has(t))) continue; // already released by an earlier question
    const topic = nextTopic(fTopics, asked);
    if (!topic || topic === untruthTopic) continue;
    asked.add(topic);
    specifics.push({ topic, fact: f });
  }
  // Group facts that share the chosen topic as targets.
  for (const { topic, fact } of specifics) {
    const targets = facts.filter((f) => !gatedFact(f) && topicsOfFact(f).includes(topic) && f.untruth === undefined).map((f) => f.id);
    b.add(TOPIC_PHRASES[topic], fact.relevance === "key" ? "key fact" : "risk factor", targets.length > 0 ? targets : [fact.id]);
  }

  const WARM = [SCRIPT_PHRASES.empathy, SCRIPT_PHRASES.warmUp, SCRIPT_PHRASES.empathyShort, SCRIPT_PHRASES.warmUp2];
  const warm = (n: number): void => {
    for (let i = 0; i < n; i++) b.add(WARM[i]!, "empathy: build rapport");
  };

  if (untruthFact && untruthTopic) {
    // Lie: probe, warm lines, catch (a catch that is itself empathy comes right after the probe).
    const isLie = untruthFact.untruth!.kind === "lie";
    const c = catchLine(untruthFact, untruthTriggers);
    if (c.viaEmpathy && warmLines > 1) warm(warmLines - 1);
    b.asked.add(untruthTopic);
    b.add(TOPIC_PHRASES[untruthTopic], isLie ? "lie probe" : "untruth probe", [untruthFact.id]);
    if (c.viaEmpathy) {
      b.add(SCRIPT_PHRASES.empathyConcern, isLie ? "catch the lie (empathy)" : "clarify (empathy)", [untruthFact.id]);
    } else {
      warm(warmLines);
      b.add(`${SCRIPT_PHRASES.reassureCatch} ${c.text}`, isLie ? "catch the lie" : "clarify the untruth", [untruthFact.id]);
    }
  } else {
    warm(1);
  }

  // ICE concern.
  if (concern) {
    b.add(`${SCRIPT_PHRASES.empathyConcern} ${TOPIC_PHRASES.concerns}`, "ICE: concern", [concern.id]);
  }

  // Rapport-gated fact (impact on life): its own topic after a warm line.
  const gated = facts.find((f) => gatedFact(f) && f.untruth === undefined && nextTopic(topicsOfFact(f), b.asked) !== undefined);
  if (gated) {
    const topic = nextTopic(topicsOfFact(gated), b.asked)!;
    b.asked.add(topic);
    b.add(`${SCRIPT_PHRASES.empathyShort} ${TOPIC_PHRASES[topic]}`, "gated fact (rapport)", [gated.id]);
  }

  // Diagnostic order: a must test, else a plausible one.
  if (pick) b.add(orderPhrase(pick.method, pick.region), "order", [`${pick.method}${pick.region ? `:${pick.region}` : ""}`]);

  b.add(SCRIPT_PHRASES.reassurance, "reassurance");
  b.add(SCRIPT_PHRASES.closing, "closing");
  return { caseId: caseFile.caseId, personaId, lines: b.lines };
}
