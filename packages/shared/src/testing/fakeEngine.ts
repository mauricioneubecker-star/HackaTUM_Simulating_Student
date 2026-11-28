/**
 * FakePatientEngine: keyword mock implementing the PatientEngine contract.
 * No LLM, no network, deterministic. Lets T-CM4 (agent/server) and T-CM5
 * (frontend) build and test the full loop before the real engine (T-CM2/T-CM3)
 * exists. Replaced by @vip/engine; keep it for tests and offline demos.
 *
 * Behaviour: a closing cue ("thank you", "that's all", "goodbye") ends the encounter with the
 * persona's `closing` exit line (plan.end; `ended` once committed). Otherwise the first fact whose
 * keyword occurs in the student text is released (vague first if it has one), otherwise
 * "Not that I've noticed." (with a `not_in_case` deflection if a hint topic no fact covers was
 * detected). Streaming honours the abort signal.
 *
 * External speaker (CONTRACTS §5 0.1.3, `EngineConfig.externalSpeaker`): the reply's `text` stream is empty and
 * `speakerPrompt` is "Say exactly: <answer>" (pipeline A, T-CM10). Commit has no markers to read: a planned release
 * counts as revealed if the heard transcript contains the answer (normalised), or if the reply was not interrupted;
 * an interrupted reply with no match leaves the fact releasable.
 */

import type { FactId, MvpCaseFile, MvpFact, MvpPersona, PersonaId, QuestionTopic } from "../case.js";
import type {
  AffectState,
  CommitResult,
  Deflection,
  EmotionTag,
  FactRelease,
  FactStage,
  PatientEngine,
  PatientEngineFactory,
  PatientReply,
  PersonaProfile,
  ReplyResult,
  SessionSnapshot,
  SessionState,
  SpokenReport,
  StudentAct,
  TurnPlan,
} from "../runtime.js";
import { EMOTION_TAGS } from "../runtime.js";

const CALM: AffectState = {
  anxiety: 0.2,
  irritation: 0.1,
  sadness: 0.1,
  pain: 0.2,
  embarrassment: 0,
  label: "neutral",
  intensity: 0.2,
};

/** Closing cues of the fake analyzer (the real RuleAnalyzer's `closing` act is richer). */
const CLOSING_CUE = /\b(thank you|thanks|that's all|that is all|goodbye|bye)\b/i;

/** A few topic hints so the fake can emit `not_in_case` deflections (the real analyzer has a full lexicon). */
const TOPIC_HINTS: Partial<Record<QuestionTopic, string[]>> = {
  travel: ["travel", "abroad", "trip", "holiday"],
  fever: ["fever", "temperature"],
  cough: ["cough"],
  weight: ["weight"],
  drugs: ["drugs", "cannabis"],
};

/** Extra plan fields of one fake turn. */
interface FakeTurn {
  topics: QuestionTopic[];
  acts: StudentAct[];
  deflections: Deflection[];
  end?: { exitLine: string };
}

const NO_TURN: FakeTurn = { topics: [], acts: [], deflections: [] };

/**
 * Yield a string word by word with a small delay, imitating LLM streaming. Stops early when
 * `signal` aborts; a stream that stops before the last word counts as aborted.
 * @param text Text to stream.
 * @param progress Receives the text streamed so far.
 * @param onEnd Called when the stream ends, with whether it was cut short.
 * @param signal Abort signal (barge-in / cancel).
 * @param delayMs Delay between words.
 * @returns Async iterable of text deltas.
 */
async function* streamWords(
  text: string,
  progress: { streamed: string },
  onEnd: (aborted: boolean) => void,
  signal?: AbortSignal,
  delayMs = 15,
): AsyncIterable<string> {
  let completed = false;
  try {
    for (const word of text.split(/(?<= )/)) {
      if (signal?.aborted) return;
      await new Promise((r) => setTimeout(r, delayMs));
      if (signal?.aborted) return;
      progress.streamed += word;
      yield word;
    }
    completed = true;
  } finally {
    onEnd(!completed);
  }
}

/**
 * Topics of a fact: the topics of its `specific_question:x` / `follow_up:x` triggers.
 * @param fact Fact from the case.
 * @returns Topics.
 */
function factTopics(fact: MvpFact): string[] {
  return (fact.triggers ?? []).flatMap((t) => {
    const m = /^(?:specific_question|follow_up):(.+)$/.exec(t);
    return m?.[1] ? [m[1]] : [];
  });
}

/**
 * Build a minimal PersonaProfile without the real persona model.
 * @param persona Persona from the case.
 * @returns A profile with fixed timings and plain instructions.
 */
function fakeProfile(persona: MvpPersona): PersonaProfile {
  const allowed = persona.personality.voice.allowedTags.filter((t): t is EmotionTag =>
    (EMOTION_TAGS as readonly string[]).includes(t),
  );
  return {
    personaId: persona.id,
    baselineAffect: CALM,
    baselineRapport: persona.personality.behaviour.rapportStart,
    styleRules: [],
    maxSentences: 2,
    voice: {
      ttsVoice: persona.personality.voice.ttsVoiceId,
      baseInstructions: `Speak as ${persona.person.name}, a patient. Mood: ${persona.mood}.`,
      allowedTags: allowed,
      speed: 1,
    },
    timing: { minInterruptionMs: 500, minEndpointingMs: 500, maxEndpointingMs: 3000 },
  };
}

/**
 * Normalise text for the external-speaker heard-text match: lowercase, letters and digits only.
 * @param s Text.
 * @returns The normalised text.
 */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * The empty text stream of an external-speaker reply (the words come from the speech model).
 * @param onEnd Called once when the stream ends (never aborted: nothing was cut short).
 * @returns Async iterable that yields nothing.
 */
async function* noWords(onEnd: (aborted: boolean) => void): AsyncIterable<string> {
  onEnd(false);
}

class FakePatientEngine implements PatientEngine {
  readonly profile: PersonaProfile;
  private state: SessionState;
  private pending = new Map<string, { plan: TurnPlan; text: string }>();
  private coveredTopics: Set<string>;
  private persona: MvpPersona;

  /**
   * @param caseFile Case to play.
   * @param personaId Persona to play.
   * @param sessionId Session id.
   * @param externalSpeaker True for pipeline A: replies carry `speakerPrompt` instead of streamed text.
   */
  constructor(
    private readonly caseFile: MvpCaseFile,
    personaId: PersonaId,
    readonly sessionId: string,
    private readonly externalSpeaker = false,
  ) {
    const persona = caseFile.personas.find((p) => p.id === personaId);
    if (!persona) throw new Error(`Unknown persona ${personaId} in ${caseFile.caseId}`);
    this.persona = persona;
    this.profile = fakeProfile(persona);
    const facts: SessionState["facts"] = {};
    for (const f of caseFile.medical.facts) facts[f.id] = { stage: "hidden", addressedTurns: [] };
    this.coveredTopics = new Set(caseFile.medical.facts.flatMap(factTopics));
    this.state = {
      sessionId,
      caseId: caseFile.caseId,
      personaId,
      turn: 0,
      rapport: persona.personality.behaviour.rapportStart,
      affect: CALM,
      facts,
      ice: {},
      history: [],
      ended: false,
    };
  }

  get caseId(): string {
    return this.caseFile.caseId;
  }
  get personaId(): PersonaId {
    return this.persona.id;
  }

  /**
   * @param signal Aborts the streamed text.
   * @returns Opening reply (opener only).
   */
  async open(signal?: AbortSignal): Promise<PatientReply> {
    return this.reply(this.persona.opener, [], NO_TURN, signal);
  }

  /**
   * Closing cue → end trigger; else keyword-match the student text against fact keywords.
   * @param studentText Student utterance.
   * @param opts signal aborts the streamed text.
   * @returns Reply with at most one released fact.
   */
  async respond(studentText: string, opts?: { signal?: AbortSignal }): Promise<PatientReply> {
    this.autocommit();
    this.state.turn += 1;
    this.state.history.push({ role: "student", text: studentText, turn: this.state.turn });
    const lower = studentText.toLowerCase();
    const exitLine = this.persona.endTriggers.find((t) => t.if === "closing")?.exitLine;
    if (exitLine && CLOSING_CUE.test(studentText))
      return this.reply(exitLine, [], { ...NO_TURN, acts: ["closing"], end: { exitLine } }, opts?.signal);
    const fact = this.caseFile.medical.facts.find((f) => (f.keywords ?? []).some((k) => lower.includes(k)));
    if (!fact) {
      const topics = (Object.keys(TOPIC_HINTS) as QuestionTopic[]).filter((t) =>
        TOPIC_HINTS[t]!.some((k) => lower.includes(k)),
      );
      const deflections = topics
        .filter((t) => !this.coveredTopics.has(t))
        .map((topic): Deflection => ({ topic, reason: "not_in_case" }));
      return this.reply("Not that I've noticed.", [], { ...NO_TURN, topics, deflections }, opts?.signal);
    }
    const release = this.releaseFor(fact);
    return this.reply(release.say, [release], NO_TURN, opts?.signal);
  }

  /**
   * Advance fact stages for released facts if their text was heard.
   * @param replyId Reply to commit.
   * @param spoken What was heard.
   * @returns Revealed facts.
   */
  commit(replyId: string, spoken: SpokenReport): CommitResult {
    const p = this.pending.get(replyId);
    if (!p) return { revealed: [], iceRevealed: [], unheard: [] };
    this.pending.delete(replyId);
    const heardAll = this.externalSpeaker
      ? !spoken.interrupted || norm(spoken.heardText).includes(norm(p.text))
      : !spoken.interrupted || spoken.heardText.trim() === p.text.trim();
    const result: CommitResult = { revealed: [], iceRevealed: [], unheard: [] };
    for (const r of p.plan.releases) {
      if (heardAll) {
        this.state.facts[r.id] = { ...this.state.facts[r.id]!, stage: r.toStage, spokenAtTurn: p.plan.turn };
        result.revealed.push({ id: r.id, stage: r.toStage });
      } else result.unheard.push(r.id);
    }
    this.state.history.push({
      role: "patient",
      text: spoken.heardText,
      turn: p.plan.turn,
      interrupted: spoken.interrupted,
    });
    if (p.plan.end) this.state.ended = true;
    return result;
  }

  /** @returns Read-only copy of the state. */
  snapshot(): SessionSnapshot {
    return structuredClone({
      sessionId: this.state.sessionId,
      caseId: this.state.caseId,
      personaId: this.state.personaId,
      turn: this.state.turn,
      rapport: this.state.rapport,
      affect: this.state.affect,
      ended: this.state.ended,
      facts: this.state.facts,
      ice: this.state.ice,
    });
  }

  /**
   * Choose wording and target stage for a fact.
   * @param fact The matched fact.
   * @returns The release.
   */
  private releaseFor(fact: MvpFact): FactRelease {
    const stage: FactStage = this.state.facts[fact.id]?.stage ?? "hidden";
    if (fact.untruth?.kind === "lie" && stage === "hidden")
      return { id: fact.id, toStage: "untruth", say: fact.untruth.stated, because: "fake:lie" };
    if (fact.vague && stage === "hidden")
      return { id: fact.id, toStage: "vague", say: fact.vague, because: "fake:vague" };
    return {
      id: fact.id,
      toStage: stage === "untruth" ? "corrected" : "full",
      say: fact.lay,
      because: "fake:keyword",
    };
  }

  /** Commit any reply that was never committed, as fully heard. */
  private autocommit(): void {
    for (const [id, p] of this.pending) this.commit(id, { heardText: p.text, interrupted: false });
  }

  /**
   * Package text as a PatientReply.
   * @param text Patient text.
   * @param releases Released facts.
   * @param turn Topics, acts, deflections and end trigger of this turn.
   * @param signal Aborts the streamed text (done resolves with aborted: true).
   * @returns The reply.
   */
  private reply(text: string, releases: FactRelease[], turn: FakeTurn, signal?: AbortSignal): PatientReply {
    const replyId = `${this.sessionId}-r${this.state.turn}`;
    const plan: TurnPlan = {
      turn: this.state.turn,
      analysis: { topics: turn.topics, acts: turn.acts, source: "rules", ms: 0 },
      releases,
      iceReleases: [],
      deflections: turn.deflections,
      rapport: this.state.rapport,
      affect: this.state.affect,
      ...(turn.end ? { end: turn.end } : {}),
    };
    this.pending.set(replyId, { plan, text });
    const started = Date.now();
    let resolveDone!: (r: ReplyResult) => void;
    const done = new Promise<ReplyResult>((r) => (resolveDone = r));
    const progress = { streamed: "" };
    /**
     * Resolve `done` (first call wins).
     * @param aborted Whether the stream was cut short.
     * @returns Nothing.
     */
    const finish = (aborted: boolean): void =>
      resolveDone({
        raw: aborted ? progress.streamed : text,
        clean: aborted ? progress.streamed : text,
        sentences: [{ text, tags: [], refs: releases.map((r) => r.id as FactId) }],
        aborted,
        usage: { inputTokens: 0, outputTokens: 0 },
        timings: { analyzeMs: 0, planMs: 0, speakerTotalMs: Date.now() - started },
      });
    signal?.addEventListener("abort", () => finish(true), { once: true });
    return {
      replyId,
      turn: this.state.turn,
      plan,
      tts: { voice: this.profile.voice.ttsVoice, instructions: this.profile.voice.baseInstructions, speed: 1 },
      text: this.externalSpeaker ? noWords(finish) : streamWords(text, progress, finish, signal),
      ...(this.externalSpeaker ? { speakerPrompt: `Say exactly: ${text}` } : {}),
      done,
    };
  }
}

/** Factory for the fake engine; ignores llm, reads only `config.externalSpeaker`. */
export const fakeEngineFactory: PatientEngineFactory = {
  /**
   * @param opts Case, persona and optional session id.
   * @returns A FakePatientEngine.
   */
  create(opts) {
    return new FakePatientEngine(
      opts.caseFile,
      opts.personaId,
      opts.sessionId ?? `fake-${Date.now()}`,
      opts.config.externalSpeaker === true,
    );
  },
};
