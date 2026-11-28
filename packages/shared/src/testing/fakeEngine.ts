/**
 * FakePatientEngine: keyword mock implementing the PatientEngine contract.
 * No LLM, no network, deterministic. Lets T-CM4 (agent/server) and T-CM5
 * (frontend) build and test the full loop before the real engine (T-CM2/T-CM3)
 * exists. Replaced by @vip/engine; keep it for tests and offline demos.
 *
 * Behaviour: the first fact whose keyword occurs in the student text is
 * released (vague first if it has one), otherwise "Not that I've noticed."
 */

import type { FactId, MvpCaseFile, MvpFact, MvpPersona, PersonaId } from "../case.js";
import type {
  AffectState,
  CommitResult,
  EmotionTag,
  FactRelease,
  FactStage,
  PatientEngine,
  PatientEngineFactory,
  PatientReply,
  PersonaProfile,
  SessionSnapshot,
  SessionState,
  SpokenReport,
  TurnPlan,
} from "../runtime.js";
import { EMOTION_TAGS } from "../runtime.js";

const CALM: AffectState = {
  anxiety: 0.2,
  irritation: 0.1,
  sadness: 0.1,
  pain: 0.2,
  embarrassment: 0,
  label: "calm",
  intensity: 0.2,
};

/**
 * Yield a string word by word with a small delay, imitating LLM streaming.
 * @param text Text to stream.
 * @param delayMs Delay between words.
 * @returns Async iterable of text deltas.
 */
async function* streamWords(text: string, delayMs = 15): AsyncIterable<string> {
  for (const word of text.split(/(?<= )/)) {
    await new Promise((r) => setTimeout(r, delayMs));
    yield word;
  }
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

class FakePatientEngine implements PatientEngine {
  readonly profile: PersonaProfile;
  private state: SessionState;
  private pending = new Map<string, { plan: TurnPlan; text: string }>();
  private persona: MvpPersona;

  /**
   * @param caseFile Case to play.
   * @param personaId Persona to play.
   * @param sessionId Session id.
   */
  constructor(
    private readonly caseFile: MvpCaseFile,
    personaId: PersonaId,
    readonly sessionId: string,
  ) {
    const persona = caseFile.personas.find((p) => p.id === personaId);
    if (!persona) throw new Error(`Unknown persona ${personaId} in ${caseFile.caseId}`);
    this.persona = persona;
    this.profile = fakeProfile(persona);
    const facts: SessionState["facts"] = {};
    for (const f of caseFile.medical.facts) facts[f.id] = { stage: "hidden", addressedTurns: [] };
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

  /** @returns Opening reply (opener only). */
  async open(): Promise<PatientReply> {
    return this.reply(this.persona.opener, [], "");
  }

  /**
   * Keyword-match the student text against fact keywords.
   * @param studentText Student utterance.
   * @returns Reply with at most one released fact.
   */
  async respond(studentText: string): Promise<PatientReply> {
    this.autocommit();
    this.state.turn += 1;
    this.state.history.push({ role: "student", text: studentText, turn: this.state.turn });
    const lower = studentText.toLowerCase();
    const fact = this.caseFile.medical.facts.find((f) => (f.keywords ?? []).some((k) => lower.includes(k)));
    if (!fact) return this.reply("Not that I've noticed.", [], studentText);
    const release = this.releaseFor(fact);
    return this.reply(release.say, [release], studentText);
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
    const heardAll = !spoken.interrupted || spoken.heardText.trim() === p.text.trim();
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
   * @param _student Student text (unused).
   * @returns The reply.
   */
  private reply(text: string, releases: FactRelease[], _student: string): PatientReply {
    const replyId = `${this.sessionId}-r${this.state.turn}`;
    const plan: TurnPlan = {
      turn: this.state.turn,
      analysis: { topics: [], acts: [], source: "rules", ms: 0 },
      releases,
      iceReleases: [],
      deflections: [],
      rapport: this.state.rapport,
      affect: this.state.affect,
    };
    this.pending.set(replyId, { plan, text });
    const started = Date.now();
    return {
      replyId,
      turn: this.state.turn,
      plan,
      tts: { voice: this.profile.voice.ttsVoice, instructions: this.profile.voice.baseInstructions, speed: 1 },
      text: streamWords(text),
      done: Promise.resolve({
        raw: text,
        clean: text,
        sentences: [{ text, tags: [], refs: releases.map((r) => r.id as FactId) }],
        aborted: false,
        usage: { inputTokens: 0, outputTokens: 0 },
        timings: { analyzeMs: 0, planMs: 0, speakerTotalMs: Date.now() - started },
      }),
    };
  }
}

/** Factory for the fake engine; ignores llm and config. */
export const fakeEngineFactory: PatientEngineFactory = {
  /**
   * @param opts Case, persona and optional session id.
   * @returns A FakePatientEngine.
   */
  create(opts) {
    return new FakePatientEngine(opts.caseFile, opts.personaId, opts.sessionId ?? `fake-${Date.now()}`);
  },
};
