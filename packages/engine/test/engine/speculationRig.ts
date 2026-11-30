/**
 * #218 (T-CM114): shared rig of the speculative speaker tests (`speculation.test.ts`, `speculationSwitchOff.test.ts`): a
 * scripted brain guard (a policy's plan, then the turn's script), a fake LLM client that composes the actor's reply from
 * the request's context. Uses nothing of the speculative speaker itself, so `speculationSwitchOff.test.ts` also runs on
 * the base commit that generates its golden. Fakes only; no network.
 */
import type {
  BrainDecision,
  Deflection,
  DisclosurePolicy,
  FactRelease,
  LlmClient,
  LlmRequest,
  LlmStreamItem,
  MvpCaseFile,
  PersonaId,
  PersonaProfile,
  QuestionTopic,
  StageIntent,
  TurnPlan,
} from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { effectiveFacts, getPersona } from "../../src/director/caseView.js";
import { TemplateSpeaker } from "../../src/engine/stubs.js";
import type { BrainGuardFactory } from "../../src/engine/types.js";
import { fakePolicy } from "./fakes.js";

export const CASE = loadRepoCase("angina-stable-001");
export const PERSONA = "P-downplayer" as PersonaId;

/** What the scripted guard does with the rule plan on one turn (the "brain's" final plan). */
export interface BrainScript {
  /** Facts the brain withholds (removed from the rule plan's releases). */
  drop?: string[];
  /** Hidden facts the brain adds (released in full). */
  add?: string[];
  deflections?: Deflection[];
  /** ICE items the brain releases instead of the rule plan's. */
  ice?: string[];
  end?: string;
  orders?: TurnPlan["orders"];
  direction?: { intent: StageIntent; note?: string };
  appraisal?: Record<string, number>;
  /** Topics the brain reads instead of the rule analysis's. */
  topics?: QuestionTopic[];
}

/** A fixed decision (the scripted guard ignores it). */
export const DECISION: BrainDecision = { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "t" };

/**
 * Guard factory that plans with a policy (default: the fake policy) and then applies the current script.
 * @param current Holder of the script for the next turn.
 * @param current.script The script.
 * @param basePolicy The policy the "brain" plans with before the script (e.g. the session's real policy).
 * @returns BrainGuardFactory.
 */
export function scriptedGuard(current: { script: BrainScript }, basePolicy: (caseFile: MvpCaseFile, personaId: PersonaId, profile: PersonaProfile) => DisclosurePolicy = (c, p) => fakePolicy(c, p)): BrainGuardFactory {
  return (caseFile, personaId, profile) => {
    const policy = basePolicy(caseFile, personaId, profile);
    const facts = new Map(effectiveFacts(caseFile, personaId).map((f) => [f.id as string, f]));
    const persona = getPersona(caseFile, personaId);
    return {
      analysis: ({ ruleAnalysis }) => ({
        analysis: {
          ...ruleAnalysis,
          source: "llm",
          ...(current.script.topics ? { topics: current.script.topics } : {}),
          ...(current.script.appraisal ? { appraisal: { deltas: current.script.appraisal, reason: "t" } } : {}),
        },
        events: [],
      }),
      plan: ({ state, analysis, rapport }) => {
        const s = current.script;
        const base = policy.plan(state, analysis, rapport);
        const releases: FactRelease[] = base.releases.filter((r) => !(s.drop ?? []).includes(r.id));
        for (const id of s.add ?? []) {
          const f = facts.get(id);
          if (f && state.facts[f.id]?.stage === "hidden" && !releases.some((r) => r.id === f.id)) {
            releases.push({ id: f.id, toStage: "full", say: f.lay, because: "brain_add" });
          }
        }
        const iceReleases = s.ice
          ? persona.ice.filter((i) => s.ice!.includes(i.id) && !state.ice[i.id]?.released).map((i) => ({ id: i.id, type: i.type, text: i.text, because: "t" }))
          : base.iceReleases;
        return {
          plan: {
            ...base,
            releases,
            iceReleases,
            ...(s.deflections ? { deflections: s.deflections } : {}),
            ...(s.end ? { end: { exitLine: s.end } } : {}),
            ...(s.orders ? { orders: s.orders } : {}),
          },
          ...(s.direction ? { direction: { intent: s.direction.intent, note: s.direction.note ?? "", refs: [] } } : {}),
          events: [],
        };
      },
    };
  };
}

/** A fake LLM client that answers the actor with `TemplateSpeaker.compose` of the request's context, word by word. */
export interface ComposingLlm extends LlmClient {
  calls: LlmRequest[];
  /** Fail the next call after its first delta. */
  failNext: boolean;
}

/**
 * @param delayMs Pause before each word.
 * @returns The client.
 */
export function composingLlm(delayMs = 1): ComposingLlm {
  const llm: ComposingLlm = {
    calls: [],
    failNext: false,
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      llm.calls.push(req);
      const fail = llm.failNext;
      llm.failNext = false;
      const words = TemplateSpeaker.compose(req.meta!.ctx!).split(/(?<= )/);
      for (const [i, text] of words.entries()) {
        await new Promise((r) => setTimeout(r, delayMs));
        if (req.signal?.aborted) return;
        if (fail && i === 1) throw new Error("provider down");
        yield { type: "delta", text };
      }
      yield { type: "usage", inputTokens: 2200, outputTokens: words.length };
    },
  };
  return llm;
}

