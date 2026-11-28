/**
 * Small inline fakes for the engine tests (T-CM2 S1.4a): a keyword analyzer and a simplified release policy, so the
 * engine's session / commit mechanics are testable before the real RuleAnalyzer (stream B) and
 * RuleDisclosurePolicy (stream A) are merged. They implement only what the contract suite and these tests need;
 * the real release rules are tested in test/director/.
 */
import type {
  Deflection,
  DisclosurePolicy,
  EngineDeps,
  FactRelease,
  FactStage,
  LlmClient,
  LlmStreamItem,
  MvpCaseFile,
  PersonaId,
  QuestionTopic,
  StudentAct,
  TurnAnalysis,
  TurnAnalyzer,
} from "@vip/shared";
import { effectiveFacts, getPersona, topicsOfFact, topicsOfIce } from "../../src/director/caseView.js";

/** Keyword → topic table of the fake analyzer (angina wording of the contract suite and these tests). */
const TOPIC_WORDS: [RegExp, QuestionTopic][] = [
  [/\b(smoke|smoking|cigarettes?)\b/, "smoking"],
  [/\b(drink|drinking|alcohol|wine|beer)\b/, "alcohol"],
  [/\bfamily\b/, "family_history"],
  [/\b(travel|travelled|abroad)\b/, "travel"],
  [/\ballerg/, "allergies"],
  [/\b(spread|radiate)\b/, "pain_radiation"],
  [/\bmedication/, "medication"],
  [/\bfever\b/, "fever"],
];

/**
 * Keyword analyzer: topics from TOPIC_WORDS, a few acts, follow-up cues inherit the previous topics.
 * @returns A TurnAnalyzer.
 */
export function fakeAnalyzer(): TurnAnalyzer {
  return {
    async analyze(utterance, ctx) {
      const t = utterance.toLowerCase();
      const topics = TOPIC_WORDS.filter(([re]) => re.test(t)).map(([, topic]) => topic);
      if (topics.length === 0 && /\b(how many|really)\b/.test(t)) topics.push(...ctx.previousTopics);
      const acts: StudentAct[] = [];
      if (/thank you|that's all/.test(t)) acts.push("closing");
      if (/summari[sz]e/.test(t)) acts.push("summary");
      if (/what brings/.test(t)) acts.push("open_question");
      if (/sounds|must be hard/.test(t)) acts.push("empathy_statement");
      if (acts.length === 0) acts.push(t.trim() ? "closed_question" : "unclear");
      return { topics: [...new Set(topics)], acts, source: "rules", ms: 0 } satisfies TurnAnalysis;
    },
  };
}

/**
 * Simplified release policy (test only): spontaneous facts on turn 0; an addressed fact steps hidden → untruth /
 * vague / full, and untruth → corrected / vague → full when addressed on a later turn than it was heard; ICE by its
 * topics; `not_in_case` for topics nobody covers; the persona's `closing` end trigger. Pure.
 * @param caseFile Case.
 * @param personaId Persona.
 * @returns A DisclosurePolicy.
 */
export function fakePolicy(caseFile: MvpCaseFile, personaId: PersonaId): DisclosurePolicy {
  const facts = effectiveFacts(caseFile, personaId);
  const persona = getPersona(caseFile, personaId);
  const covered = new Set<QuestionTopic>([...facts.flatMap(topicsOfFact), ...persona.ice.flatMap(topicsOfIce)]);
  return {
    plan(state, analysis) {
      const turn = state.turn;
      const releases: FactRelease[] = [];
      for (const f of facts) {
        const fs = state.facts[f.id] ?? { stage: "hidden" as FactStage, addressedTurns: [] };
        const addressed = topicsOfFact(f).some((t) => analysis.topics.includes(t));
        const later = fs.spokenAtTurn !== undefined && fs.spokenAtTurn < turn;
        if (turn === 0 && f.reveal === "spontaneous" && fs.stage === "hidden") {
          releases.push({ id: f.id, toStage: "full", say: f.lay, because: "spontaneous:t0" });
        } else if (addressed && fs.stage === "hidden") {
          if (f.untruth && f.untruth.kind !== "contradiction")
            releases.push({ id: f.id, toStage: "untruth", say: f.untruth.stated, because: "addressed" });
          else if (f.reveal === "vague_then_full" && f.vague)
            releases.push({ id: f.id, toStage: "vague", say: f.vague, because: "addressed" });
          else releases.push({ id: f.id, toStage: "full", say: f.lay, because: "addressed" });
        } else if (addressed && later && fs.stage === "vague") {
          releases.push({ id: f.id, toStage: "full", say: f.lay, because: "follow_up" });
        } else if (addressed && later && fs.stage === "untruth") {
          releases.push({ id: f.id, toStage: "corrected", say: f.lay, cue: "admits it", because: "caught" });
        }
      }
      const iceReleases = persona.ice
        .filter((i) => !state.ice[i.id]?.released && topicsOfIce(i).some((t) => analysis.topics.includes(t)))
        .map((i) => ({ id: i.id, type: i.type, text: i.text, because: "addressed" }));
      const deflections: Deflection[] = analysis.topics
        .filter((t) => !covered.has(t))
        .map((topic) => ({ topic, reason: "not_in_case" }));
      const exit = persona.endTriggers.find((e) => e.if === "closing");
      const end = exit && analysis.acts.includes("closing") ? { exitLine: exit.exitLine } : undefined;
      return { turn, analysis, releases: releases.slice(0, 3), iceReleases, deflections, ...(end ? { end } : {}) };
    },
  };
}

/** Engine deps with the fake analyzer and policy (everything else: defaultDeps, i.e. T-CM3's real parts). */
export const fakeDirectorDeps: Pick<EngineDeps, "analyzer" | "policy"> = {
  analyzer: () => fakeAnalyzer(),
  policy: (caseFile, personaId) => fakePolicy(caseFile, personaId),
};

/**
 * Inline fake LLM client: yields the scripted deltas, then a usage item.
 * @param deltas Raw markup deltas.
 * @returns An LlmClient (no network).
 */
export function scriptedLlm(deltas: string[]): LlmClient {
  return {
    async *stream(): AsyncIterable<LlmStreamItem> {
      for (const text of deltas) yield { type: "delta", text };
      yield { type: "usage", inputTokens: 10, outputTokens: deltas.length };
    },
  };
}
