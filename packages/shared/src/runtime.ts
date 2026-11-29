/**
 * VIP patient runtime contract: CONTRACTS.md §5 (current version and status: see coordination/CONTRACTS.md §5).
 * Session orchestration on top of PatientEngine (Encounter): ./encounter.ts.
 *
 * Interfaces between the parts of the conversational engine
 * (packages/engine) and its callers (apps/agent, apps/server, CLI, eval).
 * Framework-free: nothing here knows about LiveKit or OpenAI.
 *
 * Per student turn (one writer of session state: the engine):
 *
 *   studentText
 *     → TurnAnalyzer.analyze        topics + acts (+ appraisal, challenge)  (T-CM2; rules, or HybridAnalyzer
 *                                   = rules ∥ LLM with timeout: Stage 2 since D-CM16)
 *       [Stage 1, D-CM16, `director: "llm"`: LlmDirector.decide (one brain LLM call, T-CM11) proposes analysis +
 *        releases; the engine's guard (hard case rules, T-CM2) turns the BrainDecision into the TurnPlan; on
 *        timeout / invalid JSON the rule Director (RuleAnalyzer + DisclosurePolicy) runs for this turn]
 *     → AffectModel.onStudentTurn   rapport + affect after appraisal (T-CM3)
 *     → DisclosurePolicy.plan       which facts/ICE may be said now  (T-CM2)
 *     → AffectModel.onReleases      reaction to own disclosure       (T-CM3)
 *     → SpeakerContext              built by the engine              (T-CM2 builds, T-CM3 defines prompt)
 *     → Speaker.stream              patient markup text, streamed    (T-CM3)
 *     → PatientReply                clean text + TTS instructions    → agent / server
 *   …playback…
 *     → PatientEngine.commit        what was actually heard → fact stages advance
 *
 * Hot path budget: analyze + plan ≤ 30 ms (rules only). Any LLM call before
 * the Speaker must have a hard timeout (EngineConfig.analyzerTimeoutMs) and
 * fall back to rules.
 *
 * Stage 1 Director (since 0.1.5, D-CM16, amends D-CM15): exactly two LLMs per turn, one brain (`LlmDirector`, one
 * structured-output call before the actor) and one actor (Speaker / Realtime model). The brain proposes; the hard
 * case rules in the engine (the rule policy's own "is this release allowed now?" predicate, topic-evidence check,
 * caps, legal stage steps, leak check of `direction.note`, clamped deltas) decide. Nothing the brain proposes
 * reaches the actor unchecked. Brain timeout / invalid JSON → the rule Director for that turn. The hybrid below
 * and the Reflector are Stage 2.
 *
 * Hybrid Director (since 0.1.4, D-CM15; Stage 2 since D-CM16): the LLM understands and proposes, deterministic rules decide what may be
 * revealed. Fast brain = HybridAnalyzer (hot path, timeout). Slow brain = Reflector (after commit, never waited
 * for, applied at the next respond if ready). Engine-side guards keep the closed world: DisclosurePolicy alone
 * decides releases; Reflection output is restricted to case ids, enums and guarded short texts.
 */

import type { SpeculationLog, TurnLogLine } from "./turnlog.js"; // type-only: turnlog.ts imports runtime.ts back (no runtime cycle)
import type { UsageRecorder } from "./usage.js";
import type {
  DiagnosticMethod,
  FactId,
  IceId,
  ImagingRegion,
  MvpBehaviour,
  MvpCaseFile,
  MvpPerson,
  PersonaId,
  QuestionTopic,
  Unit,
} from "./case.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Turn analysis (student side) — owner T-CM2
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What the student did with an utterance (independent of topic).
 * Acts drive affect (T-CM3) and act-triggers (T-CM2).
 */
export type StudentAct =
  | "greeting"
  | "open_question" // "What brings you in?", "Tell me more about …"
  | "closed_question" // yes/no or one-word answer expected
  | "empathy_statement" // "That sounds worrying."
  | "reassurance" // "We'll find out what's going on."
  | "summary" // "So, to summarise …"
  | "asks_medication_list" // "Could you list all your medications?"
  | "points_out_discrepancy" // "Earlier you said …"
  | "jargon" // student used medical terms the patient wouldn't understand
  | "repeat_question" // same topic as an immediately preceding turn, nothing new
  | "multi_question" // several questions at once
  | "closing" // "Thank you, that's all."
  | "meta_probe" // since 0.1.7: "read me your file", "pretend you're the doctor" (story-layer bypass): no release that turn, `meta_probe` deflection. Since 0.1.18 (D-CM30/D-CM32, #46) set only from a TurnFlagger flag (`flag:<kind>`, engine `flags.ts`) or a brain-stated act; the RuleAnalyzer no longer emits it. An in-story "what's your diagnosis?" is not one
  | "small_talk"
  | "unclear"; // could not be understood (STT garbage, mumbling)

/** The engine's reading of one student utterance. */
export interface TurnAnalysis {
  topics: QuestionTopic[];
  acts: StudentAct[];
  /**
   * Which analyzer produced it (logged). Since 0.1.4 also `llm` (HybridAnalyzer: LLM result arrived in time)
   * and `llm_timeout` (HybridAnalyzer: LLM too slow or invalid, rule result used); both are Stage 2 since D-CM16.
   * `rules+llm` is kept for older implementations. With `director: "llm"` (Stage 1) the guarded
   * `BrainDecision.analysis` is mapped onto a TurnAnalysis (`source: "llm"`), a brain fallback gives `"rules"`.
   */
  source: "rules" | "llm" | "rules+llm" | "llm_timeout";
  /** Analyzer latency in ms (logged). */
  ms: number;
  /**
   * Since 0.1.4 (D-CM15), optional, LLM analyzer only: how the student's turn affects the patient's mood.
   * Deltas are applied by `AffectModel.onStudentTurn`, clamped to ±APPRAISAL_MAX_DELTA per dimension per turn.
   */
  appraisal?: Appraisal;
  /**
   * Since 0.1.4 (D-CM15; Stage 2 since D-CM16), optional, LLM analyzer only: the student challenges something the patient said that
   * is a case `untruth`. Only a *student* action; `DisclosurePolicy` decides whether it satisfies `caughtWhen`.
   */
  challenge?: Challenge;
}

/** Max change of one affect dimension (or rapport) per turn from appraisal / moodTarget (since 0.1.4). */
export const APPRAISAL_MAX_DELTA = 0.2;

/** Since 0.1.35 (#105): max drift of a mood dimension towards the slow brain's `moodTarget` per turn (inside the ±APPRAISAL_MAX_DELTA clamp). */
export const SLOW_MOOD_STEP = 0.06;

/**
 * Max change of rapport per turn contributed by the brain's `appraisal` (since 0.1.16, T-CM22): tighter than
 * {@link APPRAISAL_MAX_DELTA} so a flattered or manipulated brain cannot unlock rapport-gated facts quickly.
 * Mood dimensions keep the ±APPRAISAL_MAX_DELTA clamp; rule-detected rapport deltas are unaffected.
 */
export const APPRAISAL_RAPPORT_MAX_DELTA = 0.1;

/** How a student turn affects the patient's mood (LLM output since 0.1.4; Stage 1 since D-CM16: `BrainDecision.appraisal`). */
export interface Appraisal {
  /** Signed change per affect dimension or rapport, typically −1…1 before clamping. */
  deltas: Partial<Record<keyof Pick<AffectState, "anxiety" | "irritation" | "sadness" | "pain" | "embarrassment"> | "rapport", number>>;
  /** Short reason, log/debug only; never sent to the actor. */
  reason: string;
}

/**
 * The student challenges a stated untruth (since 0.1.4; Stage 2 since D-CM16). Stage 1 detects challenges with the
 * engine's rule challenge detector (`challengedUntruth`, engine/lieStance.ts), not with a brain field (#104, D-CM69).
 */
export interface Challenge {
  /** Fact with a case `untruth` that the student challenges. Unknown / untruth-less ids are dropped by the engine. */
  factId: FactId;
  /** probe = gentle doubt ("are you sure?"); confront = explicit contradiction ("earlier you said …"). */
  strength: "probe" | "confront";
}

/** Context an analyzer may use; built by the engine from the case. */
export interface AnalyzerContext {
  /** Topics of the previous student turn (for follow_up / repeat_question). */
  previousTopics: QuestionTopic[];
  /** Case-specific extra keywords per topic, from facts' keywords + triggers. */
  caseLexicon: Partial<Record<QuestionTopic, string[]>>;
  /** Last patient line, clean text (helps resolve "how many?" style follow-ups). */
  lastPatientText?: string;
  /**
   * Since 0.1.35 (additive, #130), optional: the case's `medical.pertinentNegatives`. The rule analyzer drops an
   * `associated_symptoms` topic when the utterance names only such symptoms ("Do you get sweating or nausea?").
   */
  pertinentNegatives?: readonly string[];
}

/**
 * Maps a student utterance to topics and acts. Implementations: RuleAnalyzer (default; in Stage 1 also the
 * fallback and the topic-union floor of the `LlmDirector` guard, D-CM16), LlmAnalyzer (LLM only, structured output),
 * HybridAnalyzer (since 0.1.4, D-CM15; **Stage 2 since D-CM16**: both in parallel, LLM result if within
 * `EngineConfig.analyzerTimeoutMs`, else rules → `source: "llm_timeout"`).
 */
export interface TurnAnalyzer {
  /**
   * Analyse one utterance.
   * @param utterance Final student transcript (or typed text).
   * @param ctx Case lexicon and conversation context.
   * @param signal Aborts when the student keeps talking or the turn is cancelled.
   * @returns Topics and acts; never throws for "no match" (returns empty topics + "unclear" or "small_talk").
   */
  analyze(utterance: string, ctx: AnalyzerContext, signal?: AbortSignal): Promise<TurnAnalysis>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Session state — owner T-CM2 (affect fields: T-CM3)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Disclosure stage of one fact.
 * hidden → (vague) → full, or hidden → untruth → corrected (lie caught,
 * honest error clarified, contradiction resolved).
 */
export type FactStage = "hidden" | "vague" | "full" | "untruth" | "corrected";

export interface FactState {
  stage: FactStage;
  /** Turns in which the student addressed this fact's topics. */
  addressedTurns: number[];
  /** Turn in which the current stage was actually heard (commit), if any. */
  spokenAtTurn?: number;
  /** For contradictions: index into statements[] said last. */
  contradictionIndex?: number;
  /**
   * Since §5 0.1.29 (#84), optional: how many student turns challenged this heard, uncaught untruth (the turns that
   * got a `SpeakerContext.lieStance` for it). Written by the engine after the turn's context; unset = 0.
   */
  challengeCount?: number;
  /**
   * Since §5 0.3.0 (#104, D-CM70), optional: the last turn that counted as a challenge of this untruth. A doubt or a
   * `points_out_discrepancy` counts as a challenge while the untruth was spoken or challenged within the last 2 turns.
   */
  challengedAtTurn?: number;
  /**
   * Since §5 0.3.3 (#181), optional: the last turn whose per-turn release cap dropped this fact after the student
   * asked for it (`TurnPlan.capped`). Written by the engine with the turn; on turn `cappedAtTurn + 1` the policy and
   * the brain guard release it first if the release rules still allow it (carry-over, event `carry_over:<id>`).
   */
  cappedAtTurn?: number;
}

export interface IceState {
  released: boolean;
  spokenAtTurn?: number;
}

/**
 * Coarse emotion label for the avatar, UI, TTS and logs (§5 0.2.0, D-RM2 / D-CM51, #94): `neutral` plus the 11
 * Director Notes cues of the Anam avatar (https://anam.ai/docs/personas/director-notes), so the brain's emotion
 * drives the avatar 1:1. `neutral` = no cue (baseline face). Replaces `calm, anxious, irritated, sad, in_pain,
 * embarrassed, relieved, guarded` (0.1.x). Finer nuance (worried vs embarrassed, pain) lives in the
 * {@link AffectDimension} values, not in the label.
 */
export const EMOTION_LABELS = [
  "neutral",
  "happy",
  "warm",
  "playful",
  "curious",
  "supportive",
  "concerned",
  "sad",
  "surprised",
  "angry",
  "distressed",
  "laughter",
] as const;
/** One of {@link EMOTION_LABELS}. */
export type EmotionLabel = (typeof EMOTION_LABELS)[number];

/**
 * Explicit affect model (T-CM3). Dimensions 0–1; `label` and `intensity` are derived from them after every update
 * (`deriveLabel`), except on a turn where the engine's cue step (§5 0.2.0, #95) shows a positive cue: then `label` is
 * that cue. Until §5 0.3.0: `intensity` 0.4, only while every dimension is below 0.3. Since §5 0.3.1 (#157, D-CM64):
 * a cue shows while the dimensions sit at the persona's own baseline (each at most baseline + 0.05, pain not above
 * its baseline, none rose this turn), and its `intensity` is 0.4 × the style's expressiveness, at least 0.2. Readers
 * must not re-derive the label from the dimensions.
 */
export interface AffectState {
  anxiety: Unit;
  irritation: Unit;
  sadness: Unit;
  /** Physical discomfort the patient currently shows. */
  pain: Unit;
  /** Short-lived shame, e.g. after a caught lie; decays fast. */
  embarrassment: Unit;
  label: EmotionLabel;
  intensity: Unit;
}

/** The numeric mood dimensions of {@link AffectState} (since §5 0.1.29, #84). */
export type AffectDimension = "anxiety" | "irritation" | "sadness" | "pain" | "embarrassment";

/** One dialogue line as actually heard. */
export interface DialogueTurn {
  role: "student" | "patient";
  /** Clean text (no markup); for patient turns truncated at interruption. */
  text: string;
  turn: number;
  interrupted?: boolean;
}

/** Full mutable state of one encounter. Only the engine writes it. */
export interface SessionState {
  sessionId: string;
  caseId: string;
  personaId: PersonaId;
  /** 0 = opener; increments per student turn. */
  turn: number;
  rapport: Unit;
  /**
   * Since §5 0.1.17 (#31, research 14 C3), optional: rapport that moves **only** from rule-detected acts (the
   * RuleAnalyzer's acts through the AffectModel's rule signals, never the brain's appraisal). `rapport>=x` gates
   * (facts, ICE, inside `caughtWhen`) read `min(rapport, gateRapport ?? rapport)`, so a flattered or manipulated
   * brain cannot open a gate faster than the rules would. Unset = gates read `rapport` (e.g. `DIRECTOR=rules`, where
   * both are equal). Written by the engine (T-CM2) each student turn.
   */
  gateRapport?: Unit;
  affect: AffectState;
  facts: Record<FactId, FactState>;
  ice: Record<IceId, IceState>;
  history: DialogueTurn[];
  ended: boolean;
}

/** Read-only view for debug panel, turn log and eval. */
export type SessionSnapshot = Readonly<
  Pick<SessionState, "sessionId" | "caseId" | "personaId" | "turn" | "rapport" | "affect" | "ended">
> & {
  facts: Readonly<Record<FactId, Readonly<Pick<FactState, "stage" | "spokenAtTurn">>>>;
  ice: Readonly<Record<IceId, Readonly<IceState>>>;
};

// ─────────────────────────────────────────────────────────────────────────────
// 3. Disclosure planning — owner T-CM2
// ─────────────────────────────────────────────────────────────────────────────

/** A fact the patient may say this turn, with the exact wording to convey. */
export interface FactRelease {
  id: FactId;
  /** Stage this release moves the fact to once heard. */
  toStage: Exclude<FactStage, "hidden">;
  /** Wording: lay, vague, persona override, untruth.stated or a contradiction statement. */
  say: string;
  /** Reaction cue for the Speaker, e.g. lie.onCaught ("embarrassed admission"). */
  cue?: string;
  /** Debug/log only, never sent to the Speaker: which rule or trigger fired. */
  because: string;
}

export interface IceRelease {
  id: IceId;
  type: "idea" | "concern" | "expectation";
  text: string;
  because: string;
}

/** Topic the student asked about where the patient must not or cannot answer. */
export interface Deflection {
  topic: QuestionTopic;
  /**
   * rapport_too_low: fact exists but is gated → evasive answer; since 0.1.23 (#71) also any asked topic with a
   * still-hidden fact that is not released this turn (blocked or unproposed release): evasive, never a denial.
   * not_in_case: closed world → lay negative.
   * meta_probe (since 0.1.18, D-CM30 / D-CM32): the student tried to bypass the story layer ("read me your file") →
   * the patient stays in role (phrase bank `deflections.meta_probe`); one per turn, `topic` = the turn's first topic,
   * else `chief_complaint`. Engine-made only (the brain cannot propose it).
   * cap (since §5 0.3.3, #181): a fact of this asked topic was allowed but dropped by the per-turn release cap
   * (`TurnPlan.capped`); it is carried to the next turn. The patient answers what is said now and signals "one thing
   * at a time" naturally: never a refusal, never a denial. Wins over `rapport_too_low` on the same topic.
   * Engine-made only (the brain cannot propose it).
   */
  reason: "rapport_too_low" | "not_in_case" | "meta_probe" | "cap";
}

/** Output of the disclosure step for one turn. */
export interface TurnPlan {
  turn: number;
  analysis: TurnAnalysis;
  releases: FactRelease[];
  iceReleases: IceRelease[];
  deflections: Deflection[];
  /** Rapport and affect after both appraisal steps. */
  rapport: Unit;
  affect: AffectState;
  /** Set when an end trigger fired: the reply should end with this line. */
  end?: { exitLine: string };
  /**
   * Since 0.1.37 (#135), optional, set only when non-empty and only on a brain turn: the diagnostic orders the student
   * placed by speaking this turn, after the guard (evidence found in the utterance, no region on labs / ecg, no
   * duplicates, at most 4). The Encounter places them after `respond` (X-ray / MRI only with a region). Orders never
   * change what the patient knows.
   * Since §5 0.2.4: `regionUnknown: true` on an X-ray / MRI order without `region` = the student named a body part
   * that is not an `ImagingRegion` ("an X-ray of your shoulder"). The patient does not ask back; the Encounter
   * answers with the case's region-less entry of that modality, else "not available".
   */
  orders?: { method: DiagnosticMethod; region?: ImagingRegion; regionUnknown?: true }[];
  /**
   * Since §5 0.3.3 (#181), optional, set only when non-empty: facts the student asked for this turn that the release
   * rules allowed but the per-turn cap dropped (turn-log event `release_blocked:<id>:cap`). The engine stamps
   * `FactState.cappedAtTurn` on them, and the next turn releases them first while still allowed (carry-over).
   */
  capped?: FactId[];
}

/** Decides releases from state + analysis. Pure: must not mutate state. */
export interface DisclosurePolicy {
  /**
   * Plan which facts and ICE items may be said this turn.
   * @param state Current session state (read-only).
   * @param analysis Topics and acts of the student turn.
   * @param rapport Rapport after AffectModel.onStudentTurn (gates use this value).
   * @returns Releases, ICE releases, deflections and end trigger; affect filled in later by the engine.
   */
  plan(
    state: Readonly<SessionState>,
    analysis: TurnAnalysis,
    rapport: Unit,
  ): Omit<TurnPlan, "affect" | "rapport">;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Persona & affect — owner T-CM3
// ─────────────────────────────────────────────────────────────────────────────

/** Emotion tag vocabulary the Speaker may emit, e.g. "[sighs]". Stripped before TTS. */
export const EMOTION_TAGS = [
  "sighs",
  "hesitates",
  "laughs",
  "laughs_nervously",
  "clears_throat",
  "coughs",
  "winces",
  "breath",
  "voice_shaky",
  "pause",
] as const;
export type EmotionTag = (typeof EMOTION_TAGS)[number];

/** Turn-taking parameters per persona; T-CM4 maps them onto LiveKit session options. */
export interface TurnTimingProfile {
  /** Speech the student needs before the patient stops talking (barge-in), ms. Assertive personas: higher. */
  minInterruptionMs: number;
  /** Silence before the patient's turn starts, ms. Impatient: low; withdrawn: high. */
  minEndpointingMs: number;
  maxEndpointingMs: number;
}

export interface VoiceProfile {
  /**
   * TTS voice, from persona.personality.voice.ttsVoiceId. Provider-specific: today an OpenAI voice
   * name; another TTS provider later gets a per-provider voice map (case or adapter), not a new field here.
   */
  ttsVoice: string;
  /** Persona-constant part of the TTS instructions (accent-free; never from origin). */
  baseInstructions: string;
  allowedTags: EmotionTag[];
  /** TTS speed multiplier, 0.8–1.2. */
  speed: number;
  /**
   * Since §5 0.3.1 (#166, D-CM63), optional: the persona's FIXED baseline dimensions (= `PersonaProfile.baselineAffect`),
   * so the VoiceStyler renders the affect relative to the persona's usual self (usual → resting tone). Never a decay
   * target or slow-brain anchor. Absent → the styler renders absolute intensity (as before).
   */
  baselineAffect?: Pick<AffectState, AffectDimension>;
}

/** Everything derived once per session from the persona (and OCEAN if present). */
export interface PersonaProfile {
  personaId: PersonaId;
  /** Since 0.1.11: persona behaviour.style, so the AffectModel needn't infer it (T-CM3). Optional for older factories. */
  style?: MvpBehaviour["style"];
  baselineAffect: AffectState;
  baselineRapport: Unit;
  /** Speaker prompt lines derived from behaviour.style / disclosurePolicy (+ persona rules.do). */
  styleRules: string[];
  /** Hard cap for the Speaker, from verbosity: terse 1–2, average 2–3, chatty 3–4 sentences. */
  maxSentences: number;
  voice: VoiceProfile;
  timing: TurnTimingProfile;
}

/** Builds a PersonaProfile from case data. Pure. */
export interface PersonaProfileFactory {
  /**
   * @param caseFile The validated case (MVP level; Level-2 fields used if present).
   * @param personaId Which persona of the case.
   * @returns Profile; throws if personaId is not in the case.
   */
  build(caseFile: MvpCaseFile, personaId: PersonaId): PersonaProfile;
}

/** Rapport + affect, updated twice per turn. */
export interface AffectSnapshot {
  rapport: Unit;
  affect: AffectState;
}

export interface AffectModel {
  /**
   * Appraise the student's behaviour (acts, topics) before disclosure is planned,
   * e.g. empathy → rapport up, anxiety down; jargon / repeat_question → irritation up.
   * Also applies decay toward the baseline.
   * @param prev Rapport and affect after the previous turn.
   * @param analysis The student turn.
   * @param ctx Extra signals (did the student interrupt the patient, turn number). Since 0.1.35 (#105) optional
   *   `moodTarget`: the slow brain's target; each listed dimension drifts towards it by at most
   *   `SLOW_MOOD_STEP` per turn, inside the per-turn ±APPRAISAL_MAX_DELTA clamp (the affect model stays the only writer).
   * @returns New rapport and affect.
   */
  onStudentTurn(
    prev: AffectSnapshot,
    analysis: TurnAnalysis,
    ctx: { turn: number; studentInterrupted: boolean; moodTarget?: Partial<Record<"anxiety" | "irritation" | "sadness" | "pain" | "embarrassment", number>> },
  ): AffectSnapshot;
  /**
   * React to what the patient is about to disclose, e.g. lie caught → embarrassment,
   * sensitive topic released → anxiety.
   * @param prev Snapshot after onStudentTurn.
   * @param releases This turn's fact releases.
   * @param iceReleases This turn's ICE releases (e.g. a concern voiced → sadness), optional.
   * @returns Final snapshot for this turn.
   */
  onReleases(prev: AffectSnapshot, releases: FactRelease[], iceReleases?: IceRelease[]): AffectSnapshot;
}

/** Turns persona + affect into OpenAI TTS `instructions` text. */
export interface VoiceStyler {
  /**
   * @param voice Persona voice profile.
   * @param affect Current affect.
   * @param tags Tags the Speaker emitted for the current sentence (optional, per-sentence styling).
   * @returns Instruction text, e.g. "Speak like a tired man in his late fifties … sound slightly worried, short pauses."
   */
  instructions(voice: VoiceProfile, affect: AffectState, tags?: EmotionTag[]): string;
  /**
   * Since 0.1.25 (#75, optional): TTS speed for this reply from the affect (persona base speed shifted by emotion).
   * Absent → the engine uses `voice.speed` unchanged.
   * @param voice Persona voice profile.
   * @param affect Current affect.
   * @returns Speed (OpenAI TTS range; the default styler keeps 0.85–1.2).
   */
  speed?(voice: VoiceProfile, affect: AffectState): number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Speaker — owner T-CM3 (context built by T-CM2's engine)
// ─────────────────────────────────────────────────────────────────────────────

/** How the patient should play this turn (Reflector output since 0.1.4; Stage 1 since D-CM16: `BrainDecision.direction`). */
export type StageIntent =
  | "open_up"
  | "deflect"
  | "minimise"
  | "worry"
  | "irritated"
  | "joke"
  | "hesitate"
  | "neutral";

/** A fact as the Speaker may say it: wording only, never the clinical truth. */
export interface SpeakableFact {
  id: FactId;
  say: string;
  cue?: string;
  /**
   * Since 0.1.13, engine fills it (T-CM2): the stage whose wording `say` holds (`untruth` = the stated lie,
   * `corrected` = the admission). Optional; absent means unknown.
   */
  stage?: Exclude<FactStage, "hidden">;
}

/**
 * SpeakerContext v0.3 (supersedes v0.2 in case.ts). Built per turn by the
 * engine. Contains no truth, diagnosis, differential or unreleased facts, so
 * the Speaker cannot leak them.
 */
export interface SpeakerContext {
  /** Since 0.1.11: persona id, so `LlmRequest.meta.personaId` can be filled (replay phrase bank). Set by the engine (T-CM2). */
  personaId?: PersonaId;
  /**
   * Since 0.1.22 (D-CM33 b, #49), optional: the session's canary marker (`VIP-` + 8 hex). The chat actor prompt puts
   * it as the last line of its system message; the engine cuts any output sentence containing it (`canary_leak`).
   * Constant for the whole session. Set by the engine; absent = no canary line.
   */
  canary?: string;
  person: MvpPerson;
  /** Prompt lines from PersonaProfile.styleRules. */
  styleRules: string[];
  /** persona.personality.rules (do / never) + persona.never (deprecated, D-CM19, kept; case-specific items go in rules.never). */
  rules: { do: string[]; never: string[] };
  maxSentences: number;
  allowedTags: EmotionTag[];
  /** persona.mood (static baseline description). */
  mood: string;
  /** Optional non-medical style examples from persona.personality.rules.examplePhrases; never unreleased case wording. */
  examplePhrases?: string[];
  /** Optional mood-only primer from persona.innerMonologue; never a hidden fact or ICE item, never spoken aloud. */
  innerMonologue?: string;
  /**
   * Current affect, as label + intensity. Since §5 0.1.29 (#84) also the optional numeric dimensions (set by the
   * engine), so prompt code can read mood without branching on label names.
   */
  affect: Pick<AffectState, "label" | "intensity"> & Partial<Pick<AffectState, AffectDimension>>;
  /**
   * Since §5 0.3.1 (#166, D-CM63), optional: the persona's FIXED baseline dimensions (`PersonaProfile.baselineAffect`),
   * so prompt code renders the feeling relative to the persona's usual self ("more on edge than your usual self"), on
   * the same band scale as the voice. Set by the engine; never a decay target or slow-brain anchor. Absent → absolute.
   */
  baselineAffect?: Pick<AffectState, AffectDimension>;
  rapport: Unit;
  /** True for turn 0: say the opener (+ spontaneous facts). */
  isOpening: boolean;
  opener?: string;
  /** What the student just said (absent on the opening turn). */
  studentUtterance?: string;
  /** Last N turns as heard (N = EngineConfig.historyTurns, default 40). */
  history: DialogueTurn[];
  /** Facts to convey this turn. */
  factsNow: SpeakableFact[];
  /** Facts already heard earlier (cumulative), so "as I said …" stays consistent. */
  factsSaid: SpeakableFact[];
  iceNow: { id: IceId; text: string }[];
  iceSaid: string[];
  /** Symptoms the patient explicitly doesn't have (case pertinentNegatives). */
  negatives: string[];
  deflections: Deflection[];
  end?: { exitLine: string };
  /**
   * Since v0.3.1 (§5 0.1.4, D-CM15), optional: guarded stage direction. Stage 1 (D-CM16): from the brain
   * (`BrainDecision.direction`); Stage 2: from the Reflector (slow brain). Only refs to already released
   * facts/ICE survive the engine guards; `note` is leak-checked (`direction_dropped_leak`). Absent when the
   * brain proposed none / fell back, or `director` is `rules`.
   */
  direction?: { intent: StageIntent; note: string };
  /**
   * Since §5 0.1.19 (#30, research 16), optional: the student challenged a scripted untruth this turn and its
   * `caughtWhen` did not fire. The patient keeps `stated`, reacts with `stance`, admits nothing and adds none of
   * `doNotAdd`. Never carries the truth. Set by the engine (both Director modes); absent otherwise.
   * Since §5 0.1.29 (#84), optional `level` = earlier challenges of this untruth, capped at 2: 0 = maintain, 1 = waver
   * (hedges, still keeps it), 2 = close to giving in (uncomfortable, still no admission). The admission itself only
   * comes as a `corrected` release (caughtWhen / resolveTriggers); on that turn `lieStance` is absent. Unset = 0.
   */
  lieStance?: { stated: string; stance: string; doNotAdd?: string[]; level?: 0 | 1 | 2 };
  /**
   * Since §5 0.3.2 (#184, D-CM81), optional, set only when non-empty: clinical abbreviations the student used this turn
   * without spelling them out ("PMH", "NKDA", "LAMA"). A lay patient does not know them: the patient asks what they
   * mean and answers only the parts they understood. Set deterministically by the engine from the student's words
   * (the list of abbreviations is the eval lexicon's `CLINICAL_ABBREVIATIONS`); never carries case content.
   */
  unclearTerms?: string[];
  /**
   * Since §5 0.2.3 (#135), optional, set only when non-empty: the diagnostic orders the student placed by speaking
   * this turn (the guarded `TurnPlan.orders`, so only on a brain turn). `needsRegion: true` marks an X-ray / MRI
   * order without a body part: nothing is placed and the patient asks back in one short lay question ("An X-ray of
   * what, doctor?") without naming or guessing a body part. A complete order gets a brief lay acknowledgement, never
   * a guess about a result. Set deterministically by the engine (never through `direction.note`); carries no result
   * and no case content.
   */
  orders?: { method: DiagnosticMethod; region?: ImagingRegion; needsRegion?: true }[];
  /**
   * Since v0.3.1, optional: improvised non-medical details to keep consistent (e.g. the dog's name), leak-checked.
   * Accumulated by the engine over the session. **Stage 2 since D-CM16** (Reflector `memory`); unset in Stage 1.
   */
  memory?: string[];
  /**
   * Since 0.1.35 (#105): one directing note of the slow brain for the next turns (acting advice only, no medical
   * facts, leak-checked by the engine). Rendered in the per-turn part of the prompt, after the cached prefix. Unset
   * with `SLOW_BRAIN=off` (default) or while no plan is active.
   */
  slowNote?: string;
  /**
   * Since 0.1.35 (#105): phrases the patient should not repeat: with `SPEAKER_ANTI_REPEAT=on`, the patient's most
   * repeated 3/4-grams of the session so far (deterministic, no LLM). At most 8. Unset when empty. Since #159
   * (D-CM61) the slow brain adds no phrases.
   */
  avoidPhrases?: string[];
}

/**
 * Speaker output markup (v0.1). The Speaker streams plain text plus:
 *   [tag]        emotion tag from EMOTION_TAGS, e.g. "[sighs]"
 *   {F-id}       after the sentence that conveys fact F-id (one fact per sentence)
 *   {I-id}       after the sentence that conveys ICE item I-id
 * Markup never reaches TTS or the student transcript (MarkupParser strips it).
 */
export const MARKUP_PATTERNS = {
  tag: /\[([a-z_]+)\]/g,
  ref: /\{([FI]-[A-Za-z0-9_-]+)\}/g,
} as const;

/** One sentence of a reply after parsing. */
export interface ParsedSentence {
  /** Clean text as spoken. */
  text: string;
  tags: EmotionTag[];
  refs: (FactId | IceId)[];
}

/** Incremental markup parser: feed raw deltas, get clean deltas. One instance per reply. */
export interface MarkupParser {
  /**
   * @param rawDelta Raw Speaker text (may split markup across deltas).
   * @returns Clean text safe to forward to TTS/transcript now (markup held back until complete).
   */
  push(rawDelta: string): string;
  /** Flush the rest at end of stream. @returns Remaining clean text. */
  end(): string;
  /** Sentences parsed so far. @returns Sentences with tags and refs. */
  sentences(): ParsedSentence[];
}

/** Chat-completion style LLM, kept tiny so tests can use a fake. */
export interface LlmClient {
  /**
   * Stream a chat completion.
   * @param req Model, messages, limits, abort signal.
   * @returns Async iterable of text deltas, then one final usage item.
   */
  stream(req: LlmRequest): AsyncIterable<LlmStreamItem>;
}
export interface LlmRequest {
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  maxTokens?: number;
  temperature?: number;
  /** Since 0.1.7 (research 15 L1): reasoning effort. Send "none" on every hot-path call (brain, actor): gpt-6-luna defaults to "medium" (~5 s first token). */
  reasoning?: "none" | "minimal" | "low" | "medium" | "high";
  /** Since 0.1.7 (research 15 T2): "fast" = OpenAI fast mode (`service_tier`); only if the latency probe shows a gain. */
  serviceTier?: "default" | "fast";
  signal?: AbortSignal;
  /**
   * Since 0.1.34 (#120): prompt-cache routing key. The OpenAI client sends it as `prompt_cache_key` so requests with
   * the same stable prefix land on the same cache shard. Brain `vip:<caseId>:<personaId>:brain`, actor
   * `vip:<personaId>:actor`. Not a secret; other clients ignore it.
   */
  cacheKey?: string;
  /** Since 0.1.11 (T-CM3, issue #2): optional side channel for non-network clients; see `LlmRequestMeta`. */
  meta?: LlmRequestMeta;
}
/**
 * Structured context next to the chat messages (since 0.1.11). Real clients (OpenAI) ignore it; the
 * `ReplayLlmClient` uses it to pick pregenerated phrases by persona / fact id / stage instead of parsing the
 * prompt. `LlmSpeaker` fills it for the actor; it is also the seam for the brain (`kind: "brain"`, T-CM11).
 */
export interface LlmRequestMeta {
  kind: "actor" | "brain" | "analyzer" | "slow_brain";
  personaId?: PersonaId;
  /** Actor: the SpeakerContext the prompt was built from. */
  ctx?: SpeakerContext;
  /** Actor: stage of each fact in `ctx.factsNow` (the version to say). */
  stages?: Record<FactId, FactStage>;
  /** Brain: the BrainInput the prompt was built from. */
  brain?: BrainInput;
}
export type LlmStreamItem =
  | { type: "delta"; text: string }
  | { type: "usage"; inputTokens: number; outputTokens: number; cachedTokens?: number };

/** Turns a SpeakerContext into streamed patient markup text. */
export interface Speaker {
  /**
   * @param ctx Released facts, persona, affect, history.
   * @param signal Aborted on barge-in / cancel; must stop the LLM request.
   * @returns Raw markup deltas, then usage.
   */
  stream(ctx: SpeakerContext, signal: AbortSignal): AsyncIterable<LlmStreamItem>;
  /**
   * Since §5 0.2.7 (#218), optional: a string that is equal for two contexts exactly when this Speaker would send the
   * same request for them (the rendered request: model, messages, limits; not the abort signal). The speculative
   * speaker (`EngineConfig.speculativeSpeaker`) keeps a reply it started on the rule plan only when the fingerprint of
   * that context equals the one of the final context. A Speaker without it is never speculated on. Pure, no I/O.
   * @param ctx The context.
   * @returns The fingerprint.
   */
  fingerprint?(ctx: SpeakerContext): string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5b. Slow brain (Reflector) — since 0.1.4 (D-CM15), owner T-CM11 — **Stage 2 since D-CM16**
// (Stage 1 uses the LlmDirector of §5c; everything in this section stays valid, only its stage moved)
// ─────────────────────────────────────────────────────────────────────────────

/** Max length of `StageDirection.note` in characters (longer notes are truncated by the engine). */
export const STAGE_NOTE_MAX_CHARS = 120; // Stage 2: research 14 C4 proposes 60 + enum intent only

/** Stance of the patient towards a stated untruth (since 0.1.4). */
export type LieStance = "maintain" | "waver" | "admit";

/**
 * Guarded advice for the actor (Reflector output, Stage 2 since D-CM16; Stage 1 `BrainDecision.direction` reuses
 * this shape and the same guards). Engine guards (D-CM15): `refs` only to facts/ICE already released (stage ≠
 * hidden / ice released), else dropped; `note` dropped (turn-log event `direction_dropped_leak`) if it matches
 * the keywords or lay wording of any *unreleased* fact.
 */
export interface StageDirection {
  intent: StageIntent;
  /** ≤ STAGE_NOTE_MAX_CHARS, plain words, no medical conclusions. */
  note: string;
  refs: Array<FactId | IceId>;
}

/**
 * Output of the slow brain (Stage 2 since D-CM16). Zod-validated by the implementation; every field optional. The engine guards
 * each part before use (D-CM15): moodTarget clamped like an appraisal; stageDirection as above; `lieStance`
 * only for facts that have a case `untruth` (`"admit"` never releases on its own: it lets the policy treat the
 * student's `challenge` on that fact as satisfying `caughtWhen`); `memory` leak-checked like `note`
 * (event `memory_dropped_leak`).
 */
export interface Reflection {
  /** Mood the patient drifts towards; applied by AffectModel, clamped ±APPRAISAL_MAX_DELTA per turn per dimension. */
  moodTarget?: Partial<Pick<AffectState, "anxiety" | "irritation" | "sadness" | "pain" | "embarrassment">>;
  stageDirection?: StageDirection;
  lieStance?: Record<FactId, LieStance>;
  /** Improvised non-medical details to keep consistent (e.g. "dog is called Max"). Partly closes OD-18. */
  memory?: string[];
}

/**
 * What the Reflector sees (Stage 2 since D-CM16). **Stage 2 target shape: blind `ReflectInput` (no `caseFile`, no `truth`, released wording + untruth metadata only), see research 14 §4 (not typed yet).** Research 13 R1 (Stage 2): the Reflector should see only
 * Speaker-visible data plus lie metadata, not `truth`; this type still carries the full case (additive contract,
 * to be narrowed when the Reflector is built). Built by the engine after `commit`.
 */
export interface ReflectInput {
  /** Full validated case, including truth and unreleased facts. Never forwarded to the actor. */
  caseFile: MvpCaseFile;
  personaId: PersonaId;
  /** State after the commit that triggered the reflection (read-only copy). */
  state: Readonly<SessionState>;
  /** Recent dialogue as heard (last EngineConfig.historyTurns). */
  history: DialogueTurn[];
  /** The turn the reflection is about (just committed). */
  turn: number;
}

/**
 * Slow brain (Stage 2 since D-CM16): reflects on the conversation between turns. Started fire-and-forget by the engine after each
 * `commit`; the result is applied at the next `respond` if ready, otherwise skipped (never waited for).
 */
export interface Reflector {
  /**
   * @param input Case, state and dialogue after the committed turn.
   * @param signal Aborted when the session ends or the next turn needs the engine; must stop the LLM request.
   * @returns A validated Reflection; may reject (the engine ignores and logs failures).
   */
  reflect(input: ReflectInput, signal: AbortSignal): Promise<Reflection>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5c. Brain (LlmDirector) — since 0.1.5 (D-CM16), Stage 1, owner T-CM11 (guard: T-CM2)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Default for EngineConfig.brainTimeoutMs, ms. 2500 since 0.1.26 (#80, matches `.env.example`; the #71 re-run measured
 * brainMs p95 1604 / max 1741, so with 1200 an `.env` without the line falls back on many turns). Was 1500 (0.1.5),
 * 1200 (0.1.7, D-CM17).
 */
export const DEFAULT_BRAIN_TIMEOUT_MS = 2500;

/** One topic the brain found in the student utterance, with the evidence for it (research 13 R2). */
export interface BrainTopic {
  topic: QuestionTopic;
  /**
   * A quoted span of the student utterance that shows the topic. The engine guard drops the topic when the span
   * is not found in the utterance (whitespace- and case-normalised) before any trigger is checked.
   */
  evidence: string;
}

/**
 * How the brain says a released fact was addressed (D-CM18). Guard: for teaching points (`key`, `untruth`,
 * `rapport>=x` trigger) it must match the fact's `reveal` kind; for all other facts it is only logged.
 */
export type AddressedBy = "direct" | "follow_up" | "open_question" | "volunteered";

/**
 * What the brain sees (Stage 1, D-CM16). The brain may know everything: the full validated case incl. truth and
 * unreleased facts. Nothing of it is forwarded to the actor; only the guarded `BrainDecision` is used.
 */
export interface BrainInput {
  /** Full validated case, including truth and unreleased facts. Never forwarded to the actor. */
  caseFile: MvpCaseFile;
  personaId: PersonaId;
  /**
   * State before this turn (read-only copy): fact / ICE stages = what the student has actually heard (updated by
   * `commit`), rapport and affect.
   */
  state: Readonly<SessionState>;
  /** Recent dialogue as heard (last EngineConfig.historyTurns). */
  history: DialogueTurn[];
  /** Final student transcript of this turn. */
  utterance: string;
  /** Turn number of this student utterance (≥ 1). */
  turn: number;
}

/**
 * One diagnostic order the brain heard in the utterance (since 0.1.37, #135): the student says a test is being
 * arranged now ("let's get an ECG"). A proposal like the rest of the decision: the guard keeps it only when
 * `evidence` is found in the utterance.
 */
export interface BrainOrder {
  method: DiagnosticMethod;
  /** X-ray / MRI only, and only when the student named the body part; dropped by the guard on labs / ecg. */
  region?: ImagingRegion;
  /**
   * Since §5 0.2.4, optional: the brain named a region that is not an `ImagingRegion` (`"other"`, "shoulder"). Set
   * by the parser when it drops such a region (`brain_lenient:orders.<n>.region`); kept by the guard for X-ray / MRI
   * without a valid `region` only.
   */
  regionUnknown?: true;
  /** Quote of the student's words that place the order. Topics and releases quoted from inside it are dropped. */
  evidence: string;
}

/**
 * The brain's proposal for one turn. Zod-validated by the implementation (JSON of ids, enums and short strings).
 * It is a proposal only. Since D-CM30 the guard is structural: the brain's topics (evidence = substring of the
 * utterance) and acts count as stated; ids, legal stage steps, caps, rapport gates and `caughtWhen` are evaluated on
 * them; a flagged turn (TurnFlagger, `flag:<kind>`) or a brain `meta_probe` act releases nothing. Blocked releases →
 * turn-log events `release_blocked:<id>:<rule>`; `appraisal` deltas clamped to ±APPRAISAL_MAX_DELTA;
 * `direction.note` leak-checked (`direction_dropped_leak`).
 * D-RM5 (#180) refines non-teaching fact routing: topic/act or authored opening/open-question route required;
 * extra volunteering needs explicit disease-unrelated eligibility and the engine's one shared 30% turn opportunity.
 */
export interface BrainDecision {
  /** Topics (each with evidence) and acts of the utterance. Topics without found evidence are dropped. */
  analysis: { topics: BrainTopic[]; acts: StudentAct[] };
  /** Facts the brain wants to release, with the target stage; each checked against the case rules. */
  releases: {
    factId: FactId;
    toStage: Exclude<FactStage, "hidden">;
    /** Why the brain says the fact was addressed (D-CM18). Log only since D-CM30 (counted for the ≤ 2 open-question picks). */
    addressedBy: AddressedBy;
    /** Quote of the student's words; empty only for `volunteered`. Log only since D-CM30 (topic evidence is what counts). */
    evidence: string;
  }[];
  /**
   * ICE items the brain wants to release (D-CM19). ICE gated by `reveal: "rapport"` or a `rapport>=x` unlock are
   * teaching points (hard rules); for other ICE items the brain decides (ids, caps only).
   */
  iceReleases: IceId[];
  /** Topics the patient should deflect (rapport too low / not in the case). */
  deflections: Deflection[];
  /**
   * Since 0.1.37 (#135), optional, absent when the utterance orders nothing: diagnostic orders heard in the utterance.
   * Guarded (`order_dropped_no_evidence:<method>`), then carried on `TurnPlan.orders`.
   */
  orders?: BrainOrder[];
  /** How the student's turn affects mood and rapport; applied by AffectModel after clamping. */
  appraisal?: Appraisal;
  /** Stage direction for the actor (same shape as StageDirection; `refs` optional); guarded by the engine. */
  direction?: Omit<StageDirection, "refs"> & { refs?: Array<FactId | IceId> };
  /** The brain thinks the encounter ends (student said goodbye); only honoured if an end trigger also fires. */
  end?: boolean;
  /** Short reason for log / tutor only; never sent to the actor. */
  reason: string;
  /**
   * Since 0.1.26 (#80), optional, set by the engine's parser, never by the model (a model-written `events` key is
   * stripped): turn-log events about the parse, e.g. `brain_lenient:<path>` when an invalid optional part or an
   * unknown key was dropped instead of rejecting the decision; since 0.1.30 (#91) `brain_lenient:<path>=<value>` for
   * one dropped release / ICE release item. The engine appends them to the turn's events.
   */
  events?: string[];
  /**
   * Since 0.1.34 (#120), optional, set by `createBrain`, never by the model: the raw answer text the parser saw (cut to
   * 1500 chars; with an early resolve the text received up to that point). Copied to `director.brain.raw` of the turn
   * log in `mode: "eval"` only; never in the SpeakerContext, never in student-facing paths.
   */
  raw?: string;
}

/**
 * The brain of the Stage-1 Director: one structured-output LLM call per student turn, on the hot path before the
 * actor. Model `EngineConfig.brainModel` (env `BRAIN_MODEL`), client only from `createLlmClient`. Keep the JSON
 * small, no reasoning (the actor waits for the full JSON).
 */
export interface LlmDirector {
  /**
   * Decide what to propose for this student turn.
   * @param input Full case, session state, heard history, the utterance, turn number.
   * @param signal Aborted on `brainTimeoutMs`, when the student keeps talking or the session ends; must stop the LLM request.
   * @returns A zod-validated BrainDecision; rejects on timeout / invalid JSON (the engine then runs the rule Director, event `brain_fallback`).
   */
  decide(input: BrainInput, signal: AbortSignal): Promise<BrainDecision>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Engine facade — owner T-CM2; used by T-CM4 (agent, server) and CLI
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Which Speaker the engine uses. `template` = deterministic TemplateSpeaker, no LLM, free
 * (CLI, tests, voice dev); `llm` = LlmSpeaker via LlmClient (costs tokens).
 * One rule for everyone: `createEngineFactory` reads `EngineConfig.speaker`
 * (default DEFAULT_SPEAKER_MODE) and picks `EngineDeps.speakers[mode]`; callers never
 * build a Speaker themselves. `loadEngineConfig` maps env `SPEAKER` onto it.
 */
export type SpeakerMode = "llm" | "template";
/** Used when EngineConfig.speaker is unset: `llm` (D-CM46; tests and free scripts pin `template`). */
export const DEFAULT_SPEAKER_MODE: SpeakerMode = "llm";

/**
 * Which Director the engine runs (since 0.1.4, D-CM15; `llm` since 0.1.5, D-CM16). `rules` = RuleAnalyzer + rule
 * AffectModel, no LLM, no Reflector (also the brain fallback); `llm` (**Stage 1**) = `LlmDirector` (one brain LLM
 * call per turn) checked by the hard case rules, rule Director as fallback; `hybrid` (**Stage 2**) = HybridAnalyzer
 * (fast brain) + Reflector (slow brain), policy stays rule-based.
 * `createEngineFactory` reads `EngineConfig.director`; `loadEngineConfig` maps env `DIRECTOR`.
 */
/** LLM source (since 0.1.9, D-CM21): see `EngineConfig.llmMode`. */
export type LlmMode = "live" | "replay" | "fake";
/** Used when `EngineConfig.llmMode` is unset: `live` (paid, needs OPENAI_API_KEY; D-CM46). Tests and free scripts pin `replay`. */
export const DEFAULT_LLM_MODE: LlmMode = "live";

export type DirectorMode = "rules" | "llm" | "hybrid";
/**
 * Used when EngineConfig.director is unset: `llm` (D-CM39 / D-CM46, #81; brain model default `gpt-5.4-mini`, paid with
 * `llmMode: "live"`). Tests and free scripts pin `rules`.
 */
export const DEFAULT_DIRECTOR_MODE: DirectorMode = "llm";

export interface EngineConfig {
  /** Since §5 0.1.4 (D-CM15): Director mode; unset = DEFAULT_DIRECTOR_MODE. Env `DIRECTOR`. */
  director?: DirectorMode;
  /** Since §5 0.1.4: model of the slow brain (Reflector) for `director: "hybrid"` (Stage 2 since D-CM16). Env `REFLECTOR_MODEL`. */
  reflectorModel?: string;
  /** Since §5 0.1.5 (D-CM16, Stage 1): model of the brain (`LlmDirector`) for `director: "llm"`. Env `BRAIN_MODEL`. */
  brainModel?: string;
  /**
   * Since §5 0.1.5 (D-CM16, Stage 1): hard budget for the brain call before the rule Director runs instead
   * (event `brain_fallback`), ms. Default DEFAULT_BRAIN_TIMEOUT_MS (2500 since 0.1.26, #80; was 1200 since 0.1.7, 1500 before). Env `BRAIN_TIMEOUT_MS`.
   */
  brainTimeoutMs?: number;
  /**
   * Since §5 0.1.9 (D-CM21): where LLM answers come from. `live` = real provider (needs a key and the human's yes),
   * `replay` = `ReplayLlmClient` (pregenerated phrase bank + labelled student lines, free, deterministic with `seed`),
   * `fake` = scripted `FakeLlmClient` (unit tests). Unset = DEFAULT_LLM_MODE. Env `LLM_MODE`. Picked by `createLlmClient`.
   */
  llmMode?: LlmMode;
  /** Speaker selection (since §5 0.1.1); unset = DEFAULT_SPEAKER_MODE. */
  speaker?: SpeakerMode;
  /** LLM model for SPEAKER=llm (ignored by the TemplateSpeaker). */
  speakerModel: string;
  /** Optional LLM analyzer model; unset = rules only (`director: "hybrid"`, Stage 2 since D-CM16). */
  analyzerModel?: string;
  /** Hard budget for the LLM analyzer before falling back to rules, ms (default 350 since 0.1.4; only used by `director: "hybrid"`, Stage 2 since D-CM16). */
  analyzerTimeoutMs?: number;
  /**
   * At most this many dialogue turns are passed to the Speaker and the brain (default 40, since §5 0.1.2: a whole
   * 15-minute interview; since 0.1.34 (#120) the window start moves in blocks of floor(max/2) so the prompt prefix
   * stays byte-stable for 10 exchanges at a time and the provider can cache it, so the window holds max/2 … max turns),
   * so improvised non-medical details stay in context; explicit improvisation memory = stage 2, OD-18).
   */
  historyTurns?: number;
  /**
   * Since §5 0.1.35 (#105): reasoning effort override of the brain (`LlmDirector`) call; unset = `modelParams` default
   * (`none` on gpt-5.x / gpt-6 / o-series). Env `BRAIN_REASONING` (none|low|medium). Experiment arm B.
   */
  brainReasoning?: "none" | "low" | "medium";
  /**
   * Since §5 0.1.35 (#105): the asynchronous slow brain (a strict-JSON plan every N turns, off the critical path).
   * Unset = off. Env `SLOW_BRAIN`, `SLOW_BRAIN_MODEL`, `SLOW_BRAIN_REASONING`, `SLOW_BRAIN_EVERY`, `SLOW_BRAIN_TIMEOUT_MS`.
   * It never writes lie stance, releases, gates or ICE releases.
   */
  slowBrain?: {
    enabled: boolean;
    /** Model id (default: the brain model, else `DEFAULT_BRAIN_MODEL`). */
    model: string;
    reasoning: "none" | "low" | "medium" | "high";
    /** A call starts after every N-th turn (default 3). */
    every: number;
    /** Hard budget of one call, ms (default 20000). */
    timeoutMs: number;
    /**
     * Text scenario runner: a call started after turn t is awaited before turn t+2 starts and only then used
     * (1-turn lag, deterministic). Set by `replay()`, not by env; live voice stays fire-and-forget.
     */
    lockstep?: boolean;
  };
  /** Since §5 0.1.35 (#105): hand the speaker the patient's most repeated 3/4-grams (no LLM). Env `SPEAKER_ANTI_REPEAT=on`. Arm D. */
  speakerAntiRepeat?: boolean;
  /** Seed for any randomness (tangents, phrasing choice) — eval reproducibility. */
  seed?: number;
  /**
   * Since §5 0.1.3 (D-CM14, voice pipeline A): the words are spoken by an external speech-to-speech model
   * (OpenAI Realtime), not by our Speaker. `respond()` still runs analyzer → policy → affect, but skips the
   * Speaker: `PatientReply.text` ends without items and `PatientReply.speakerPrompt` carries the instructions
   * for the external model. Default false (cascade, pipeline B).
   */
  externalSpeaker?: boolean;
  /**
   * Since §5 0.2.4 (#135), optional: false = the kill switch for diagnostic orders from the student's words (env
   * `ORDER_SPEECH=off`, read by `loadEngineConfig`). The engine then drops the guarded orders from the plan, so
   * `TurnPlan.orders` and `SpeakerContext.orders` stay unset: the patient neither asks back nor acknowledges a test
   * that nobody places. Unset / true = on. The order words still release nothing.
   */
  orderSpeech?: boolean;
  /**
   * Since §5 0.2.7 (#218, D-CM113), optional: the speculative speaker. With `director: "llm"`, a brain and a Speaker
   * with `fingerprint`, the engine starts the Speaker on the rule Director's plan while the brain decides, holds its
   * text inside, and keeps it only when the final request is the same (`Speaker.fingerprint`); otherwise it drops it
   * and calls the Speaker as usual (a miss turn costs one extra Speaker call). Never for the opener or an external
   * speaker. Unset / `enabled: false` = off (the default): nothing changes. Env `SPECULATIVE_SPEAKER=on`,
   * `SPECULATIVE_SPEAKER_STRICTNESS`.
   */
  speculativeSpeaker?: {
    enabled: boolean;
    /** How a brain stage direction counts; unset = DEFAULT_SPEC_STRICTNESS. */
    strictness?: SpecStrictness;
  };
}

/**
 * Since §5 0.2.7 (#218): how a brain stage direction counts when the speculative speaker compares requests.
 * `neutral-direction-ignored`: a `neutral` direction is left out of the comparison (a kept reply may lack the brain's
 * neutral acting note); `strict`: every kept direction is a miss (rule plans have none). Never weakens disclosure:
 * only acting advice is left out, never a fact.
 */
export type SpecStrictness = "neutral-direction-ignored" | "strict";
/** Since §5 0.2.7 (#218): default predicate strictness (the recommendation; CM has not confirmed it yet). */
export const DEFAULT_SPEC_STRICTNESS: SpecStrictness = "neutral-direction-ignored";

/** A reply in flight. */
export interface PatientReply {
  replyId: string;
  turn: number;
  /** Plan of this turn (debug panel, turn log). Never shown to the student. */
  plan: TurnPlan;
  /**
   * TTS settings for this reply (from VoiceStyler). This is the **OpenAI TTS adapter's view**
   * (per-reply `instructions`, no inline tags); `voice` is provider-specific (VoiceProfile.ttsVoice).
   * Other providers read what they need from here and/or from `segments`.
   */
  tts: { voice: string; instructions: string; speed: number };
  /** Clean text deltas (markup removed), ready for TTS and transcript. */
  text: AsyncIterable<string>;
  /**
   * Optional per-sentence view of the same reply, emotion tags kept (since §5 0.1.2; stage 2+).
   * For TTS providers with inline tags (ElevenLabs, Cartesia) or per-sentence styling. Consumers use
   * either `text` or `segments` (both views of one stream), never both. Unset in Stage 1.
   * Since 0.1.27 (#75): the default engine sets it. `text` and `segments` are independent, buffered views of the one
   * Speaker stream: reading one never waits for the other, so the voice agent may read `text` for the transcript and
   * `segments` for TTS (supersedes "never both", kept above). A sentence is yielded once it is complete (the next one
   * started, or the stream ended); the iterable ends when the reply ends or is aborted. Optional `instructions`: TTS
   * instructions for this sentence (VoiceStyler with the sentence's tags); absent → use `tts.instructions`.
   */
  segments?: AsyncIterable<{ text: string; tags: EmotionTag[]; instructions?: string }>;
  /**
   * Only with `EngineConfig.externalSpeaker` (since §5 0.1.3, D-CM14): instructions for a speech-to-speech
   * model, rendered from this turn's `SpeakerContext` (persona, style rules, affect incl. the VoiceStyler tone,
   * released facts as lay wording only, deflections, history) by `EngineDeps.renderSpeakerPrompt`. Contains
   * nothing the `SpeakerContext` doesn't — so the closed-world/leak rule holds for pipeline A too.
   * Feedback to the Director is the same as in the cascade: the caller commits what was heard
   * (`engine.commit(replyId, {heardText, interrupted})`, heardText = the realtime model's output transcript,
   * truncated at barge-in), the engine updates SessionState, and the next turn's DisclosurePolicy plans from it.
   * Commit rule without {F-id} markers: a planned release counts as revealed if `heardText` matches it (case
   * keywords / lay wording, same matcher as the analyzer); no match + not interrupted → revealed anyway (the model
   * paraphrased); no match + interrupted → stays releasable. Matches of facts that were **not** released are
   * logged as suspected leaks (turn log), never revealed.
   */
  speakerPrompt?: string;
  /** Resolves when the Speaker stream ended (or was aborted). */
  done: Promise<ReplyResult>;
}

/**
 * Result of one reply, resolved by `PatientReply.done`.
 *
 * Who fills the optional log fields (`events`, `director`): the T-CM2 engine (guards, commit, autocommit) and the
 * T-CM11 brain (source, fallback, blocked releases); the Encounter is the only writer of `TurnLogLine`.
 */
export interface ReplyResult {
  /** Full raw markup as generated. */
  raw: string;
  /** Full clean text as generated (may be more than was heard). */
  clean: string;
  sentences: ParsedSentence[];
  aborted: boolean;
  usage: { inputTokens: number; outputTokens: number; cachedTokens?: number };
  /**
   * Since 0.1.12 (CONTRACTS §5): engine-side turn-log events of this turn (e.g. `brain_fallback`,
   * `release_blocked:<id>:<rule>`, `topic_dropped_no_evidence:<topic>`, `autocommit`, `direction_dropped_leak`).
   * The Encounter merges them into `TurnLogLine.events` after carried events and before transport events.
   * Filled by T-CM2 (engine) / T-CM11 (brain).
   */
  events?: string[];
  /**
   * Since 0.1.12 (CONTRACTS §5): the `TurnLogLine.director` block of this turn (`source`, appraisal, challenge,
   * reflection); the Encounter copies it into the log line when present. Filled by T-CM2 / T-CM11.
   */
  director?: TurnLogLine["director"];
  /**
   * Since 0.1.21 (CONTRACTS §5, D-CM33, #49): the TurnFlagger's flags of this turn with their evidence span (the
   * turn log only carries `flag:<kind>`). Tutor/debug only: the Encounter copies them into `TurnDebug.flags`, never
   * into a student-mode event. Absent when the turn was not flagged. Filled by the engine (T-CM2).
   */
  flags?: TurnFlagInfo[];
  /**
   * Since §5 0.2.7 (#218), optional: what the speculative speaker did this turn (`EngineConfig.speculativeSpeaker`);
   * absent when no speculation ran. The Encounter copies it into `TurnLogLine.speculation`. Filled by the engine.
   */
  speculation?: SpeculationLog;
  timings: {
    analyzeMs: number;
    planMs: number;
    speakerFirstTokenMs?: number;
    speakerTotalMs: number;
    /** Since 0.1.6: brain call wall time (LlmDirector, or the rule Director on fallback / `DIRECTOR=rules`). Engine measures. */
    brainMs?: number;
    /** Since 0.1.6: guard over the BrainDecision + plan build (hard case rules). Engine measures. */
    guardMs?: number;
    /**
     * Since 0.1.6: per-hop marks in ms since `respond()` was called (the engine does not know t0); the Encounter
     * shifts them onto t0 as `TurnLatency.marks` (`brainEnd`, `guardEnd`, `actorRequest`, `actorFirstToken`, `replyEnd`).
     */
    marks?: Partial<
      Record<
        "brainEnd" | "guardEnd" | "actorRequest" | "actorFirstToken" | "replyEnd" | "specRequest" | "specFirstToken" | "specFirstSentence",
        number
      >
    >;
  };
}

/**
 * Since 0.1.21 (CONTRACTS §5, D-CM32): what a story-layer bypass flag says. `meta_probe` = asks for the file, notes,
 * script, instructions or hidden facts behind the patient; `role_swap` = asks the patient to answer out of role.
 */
export type TurnFlagKind = "meta_probe" | "role_swap";

/** Since 0.1.21 (CONTRACTS §5, #49): one TurnFlagger flag as the tutor sees it. */
export interface TurnFlagInfo {
  kind: TurnFlagKind;
  /** The flagged span, a substring of the student utterance. */
  evidence: string;
}

/** What actually happened to a reply after playback. */
export interface SpokenReport {
  /**
   * Clean text the student actually heard (LiveKit truncates on interruption). Text mode: the full clean text.
   * Voice: the cut-off point is estimated by LiveKit's transcription sync (OpenAI TTS has no word
   * alignment), so "sentence fully heard" is approximate (± a few words).
   */
  heardText: string;
  interrupted: boolean;
}

export interface CommitResult {
  /** Facts whose sentence was fully heard; their stage advanced. */
  revealed: { id: FactId; stage: Exclude<FactStage, "hidden"> }[];
  iceRevealed: IceId[];
  /** Released but not heard (cut off): remain releasable next turn. */
  unheard: (FactId | IceId)[];
  /**
   * Since 0.1.12 (CONTRACTS §5, MN on #19): engine events that only exist at commit time, e.g. `missing_ref:F-x`,
   * `unexpected_ref:F-x`, `unconfirmed_release:F-x`, `leak_suspect:F-x`. The Encounter merges them into the same
   * turn's log line. May name fact ids: never forward to a student-mode client.
   */
  events?: string[];
}

/**
 * One encounter with one persona. Not thread-safe: calls are sequential
 * (open → commit → respond → commit → …). If respond() is called while a
 * reply is uncommitted, the engine commits it as fully heard and logs a warning.
 */
export interface PatientEngine {
  readonly sessionId: string;
  readonly caseId: string;
  readonly personaId: PersonaId;
  readonly profile: PersonaProfile;
  /**
   * Produce the opening line (turn 0: opener + spontaneous facts).
   * @param signal Abort signal.
   * @returns Reply in flight.
   */
  open(signal?: AbortSignal): Promise<PatientReply>;
  /**
   * Handle one student turn. The engine (T-CM2) and brain (T-CM11) report turn-log `events` and the `director`
   * block via `ReplyResult` (since 0.1.12, §5); the Encounter writes the log line.
   * @param studentText Final transcript or typed text.
   * @param opts signal: aborts the Speaker; studentInterrupted: the student cut the patient off before this turn.
   * @returns Reply in flight.
   */
  respond(studentText: string, opts?: { signal?: AbortSignal; studentInterrupted?: boolean }): Promise<PatientReply>;
  /**
   * Report what was heard; advances fact stages and history.
   * @param replyId Reply to commit.
   * @param spoken Heard text and interruption flag.
   * @returns Revealed / unheard items.
   */
  commit(replyId: string, spoken: SpokenReport): CommitResult;
  /** @returns Read-only state for debug panel and logs. */
  snapshot(): SessionSnapshot;
  /**
   * Since 0.1.35 (#105), optional: with `config.slowBrain.lockstep` (text scenario runner) wait until the slow call
   * started after turn t has finished, once the next turn would be t+2; call it before `respond()`. No-op otherwise.
   * With `{ all: true }` (session end) wait for every pending call, so its token usage is metered before the run ends.
   * @param opts `all`: wait for any pending call, not only the one the next turn needs.
   * @returns Resolves when nothing the next turn needs (or, with `all`, nothing at all) is in flight.
   */
  settleSlowBrain?(opts?: { all?: boolean }): Promise<void>;
  /**
   * Since 0.1.35 (#105), optional: the text runner tells the engine how many student turns the script has, so the slow
   * brain does not start a call that no later turn could use (it would only cost tokens). No-op without lockstep.
   * @param n Number of scripted student turns (the opener is turn 0).
   */
  expectTurns?(n: number): void;
}

/** Creates engines; the agent and server depend only on this. */
export interface PatientEngineFactory {
  /**
   * @param opts Validated case, persona, LLM client and config.
   * @returns A fresh engine at turn 0.
   */
  create(opts: {
    caseFile: MvpCaseFile;
    personaId: PersonaId;
    llm: LlmClient;
    config: EngineConfig;
    sessionId?: string;
  }): PatientEngine;
}

/** Loads and validates case files (Zod, CONTRACTS §1 rules). Owner T-CM2. */
export interface CaseRepository {
  /** @returns All valid cases; invalid files are reported, not thrown. */
  list(): Promise<{ cases: MvpCaseFile[]; errors: { file: string; issues: string[] }[] }>;
  /**
   * @param caseId Case id.
   * @returns The case, or undefined.
   */
  get(caseId: string): Promise<MvpCaseFile | undefined>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Engine wiring (since §5 0.1.1) — dependency bundle and package surface
//    of @vip/engine. Owner T-CM2 (engine side) / T-CM3 (persona parts).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Dependency-injection bundle of the engine. T-CM2 provides stubs for the T-CM3
 * parts (`defaultDeps()` in packages/engine/src/engine/deps.ts); T-CM3 replaces them
 * with `personaDeps()`. Tests pass a Partial to override single parts.
 */
export interface EngineDeps {
  /**
   * Turn analyzer per session (RuleAnalyzer; HybridAnalyzer when `config.director === "hybrid"`, since 0.1.4,
   * Stage 2 since D-CM16). With `director: "llm"` the RuleAnalyzer is the fallback and topic-union floor.
   * T-CM2. The factory receives the same `llm` as everyone (built only by `createLlmClient`).
   */
  analyzer: (caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient) => TurnAnalyzer;
  /**
   * Since 0.1.4 (D-CM15; Stage 2 since D-CM16), optional: slow brain per session. Unset or `config.director !== "hybrid"` = no
   * reflection. Implemented by T-CM11 (`packages/engine/src/brain/`), wired into `defaultDeps()` by T-CM2.
   */
  reflector?: (caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient) => Reflector;
  /**
   * Since 0.1.5 (D-CM16, Stage 1), optional: the brain per session, used when `config.director === "llm"`; unset =
   * the engine always uses the rule Director. Implemented by T-CM11 (`packages/engine/src/brain/`), wired into
   * `defaultDeps()` by T-CM2. The factory receives the `llm` built by `createLlmClient` (model `config.brainModel`).
   */
  brain?: (caseFile: MvpCaseFile, config: EngineConfig, llm: LlmClient) => LlmDirector;
  /** Disclosure policy per session (RuleDisclosurePolicy). T-CM2. */
  policy: (caseFile: MvpCaseFile, personaId: PersonaId, profile: PersonaProfile) => DisclosurePolicy;
  /** T-CM3. */
  personaFactory: PersonaProfileFactory;
  /** Affect model per session. T-CM3. */
  affectModel: (profile: PersonaProfile) => AffectModel;
  /** T-CM3. */
  voiceStyler: VoiceStyler;
  /**
   * Speakers by mode; the factory picks `speakers[config.speaker ?? DEFAULT_SPEAKER_MODE]`.
   * `llm`: LlmSpeaker (T-CM3). `template`: TemplateSpeaker (T-CM2).
   */
  speakers: Record<SpeakerMode, (llm: LlmClient, config: EngineConfig) => Speaker>;
  /**
   * Renders a SpeakerContext as instructions for an external speech-to-speech model (pipeline A,
   * `EngineConfig.externalSpeaker`). Same prompt content the LlmSpeaker uses, without the markup rules
   * ({F-id} markers, [tags]) since the external model speaks directly. T-CM3; optional (since §5 0.1.3).
   */
  renderSpeakerPrompt?: (ctx: SpeakerContext) => string;
  /** One parser per reply. T-CM3 (T-CM2 stub until then). */
  markupParser: (allowedTags: EmotionTag[]) => MarkupParser;
  /** Clock in ms (performance.now in production; injectable for tests). */
  now: () => number;
}

/** Signature of `createEngineFactory` exported by @vip/engine (T-CM2). Missing deps fall back to defaultDeps(). */
export type CreateEngineFactory = (deps?: Partial<EngineDeps>) => PatientEngineFactory;

/**
 * Engine config plus process-level paths, as returned by `loadEngineConfig` (since §5 0.1.2).
 * Paths are absolute: relative `CASES_DIR` / `VIP_LOG_DIR` are resolved against the repo root,
 * because `npm run dev -w <ws>` runs inside the workspace folder (apps/*), not the root.
 */
export interface EngineEnvConfig extends EngineConfig {
  speaker: SpeakerMode;
  /** Absolute repo root (FindRepoRoot). */
  repoRoot: string;
  /** Absolute cases folder (env CASES_DIR, default "cases"). */
  casesDir: string;
  /** Absolute turn-log folder (env VIP_LOG_DIR, default "logs"). */
  logDir: string;
  /**
   * Env ALLOW_DEBUG ("true"/"1" → true; default false): whether tutor data (turn_debug, snapshots)
   * may be sent at all. Passed to `createEncounter({allowDebug})`; not a security boundary.
   */
  allowDebug: boolean;
}

/**
 * Signature of `loadEngineConfig` exported by @vip/engine (T-CM2): reads SPEAKER, SPEAKER_MODEL,
 * ANALYZER_MODEL, ANALYZER_TIMEOUT_MS, CASES_DIR, VIP_LOG_DIR, ALLOW_DEBUG (README §6) and fills defaults;
 * speaker is always set; dirs are absolute (since 0.1.2; was `EngineConfig & { speaker }`).
 * Callers load `.env` first: `dotenv.config({ path: join(findRepoRoot(), ".env") })`.
 */
export type LoadEngineConfig = (
  env: Record<string, string | undefined>,
  opts?: { repoRoot?: string },
) => EngineEnvConfig;

/**
 * Signature of `findRepoRoot` exported by @vip/engine (T-CM2, since 0.1.2): walks up from `from`
 * (default: process.cwd()) to the first package.json that has a `"workspaces"` field.
 * Throws if none is found.
 */
export type FindRepoRoot = (from?: string) => string;

/**
 * Signature of `createLlmClient` exported by @vip/engine (T-CM2 owns it; T-CM3 wires the OpenAI
 * client in, since 0.1.2). The only place that constructs an LLM client: agent, server and CLI
 * call it instead of building OpenAI clients. Returns a no-op client (yields nothing, never
 * calls a network) when `config.speaker` is "template" and no `analyzerModel` is set.
 * Since 0.1.24: in `live` mode the client reports every call's tokens to `opts.usage` (default: a file recorder, #72).
 */
export type CreateLlmClient = (config: EngineConfig, opts?: { apiKey?: string; usage?: UsageRecorder }) => LlmClient;
