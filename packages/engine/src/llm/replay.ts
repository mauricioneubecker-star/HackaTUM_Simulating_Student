/**
 * ReplayLlmClient (D-CM21): free, deterministic stand-in for the live LLM at the LlmClient seam.
 * Actor requests are answered from the phrase bank `cases/phrases/*.phrases.json` by semantic key
 * (persona, fact id + stage, ICE id, deflection, end); brain requests from the labelled student lines
 * `cases/student-lines/*.lines.json`, plus (#135) the labelled order lines `cases/student-lines/*.orders.json`,
 * whose lines may carry `orders`. No network.
 *
 * Ask-back (#135 step A2): the actor says the fixed lines of `speaker/orderLines.ts` for `ctx.orders` ("An X-ray of
 * what, doctor?", "Okay, doctor."). A line with `answersAskBack` ("Of your chest.") is an order only when the
 * patient's reply of the turn before, as heard in `BrainInput.history`, holds that fixed ask-back; otherwise it
 * orders nothing. Any other wording of that answer ("The chest.", "My knee.": a short utterance that is only a body
 * part, `diagnostics/regionAnswer.ts`) has no labelled line; with an ask-back pending it completes the order the same
 * way (reason `replay:ask_back_answer`), without one it is a miss like before. Limit: this reads the fixed wording, so it only works with the free speakers (template speaker,
 * replay actor); behind an LLM speaker, whose question is worded freely, the replay brain places no follow-up order.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type {
  BrainDecision, BrainInput, FactStage, LlmClient, LlmRequest, LlmRequestMeta, LlmStreamItem, SpeakerContext,
} from "@vip/shared";
import { regionAnswer } from "../diagnostics/regionAnswer.js";
import { askBackMethods, orderReplyLines } from "../speaker/orderLines.js";
import { EMPTY_PLAN_JSON } from "../slowbrain/schema.js";
import { abortableSleep, chunkWords, estimateTokens } from "./util.js";

const Phrases = z.array(z.string().min(1)).min(1);
const StageSchema = z.object({
  vague: Phrases.optional(), full: Phrases, stated: Phrases.optional(), corrected: Phrases.optional(),
});
const PersonaBankSchema = z.object({
  openers: Phrases,
  facts: z.record(z.string(), StageSchema),
  ice: z.record(z.string(), Phrases),
  deflections: z.object({ not_in_case: Phrases, rapport_too_low: Phrases, meta_probe: Phrases, cap: Phrases }),
  negatives: Phrases,
  acknowledgements: z.object({ greeting: Phrases, empathy: Phrases, filler: Phrases }),
  exitLines: Phrases,
  connectors: Phrases,
});
const PhraseFileSchema = z.object({ caseId: z.string(), personas: z.record(z.string(), PersonaBankSchema) });
const LineSchema = z.object({
  id: z.string(),
  text: z.string(),
  kind: z.string(),
  topics: z.array(z.string()),
  acts: z.array(z.string()),
  mayTrigger: z.array(z.string()),
  /** #135: diagnostic orders this line places (`*.orders.json`); `evidence` defaults to the whole utterance. */
  orders: z
    .array(z.object({ method: z.enum(DIAGNOSTIC_METHODS), region: z.enum(IMAGING_REGIONS).optional(), evidence: z.string().optional() }))
    .optional(),
  /** #135 A2: quote of the line's question, used as evidence of its topics and releases; default: the whole utterance. */
  evidence: z.string().optional(),
  /** #135 A2: the line answers the patient's "of what?" with this body part; an order only with a pending ask-back. */
  answersAskBack: z.object({ region: z.enum(IMAGING_REGIONS) }).optional(),
});
const LinesFileSchema = z.object({ caseId: z.string(), lines: z.array(LineSchema) });

type PersonaBank = z.infer<typeof PersonaBankSchema>;
type Line = z.infer<typeof LineSchema>;

/** Options of the replay client. */
export interface ReplayLlmOptions {
  /** The `cases/` directory (holds `phrases/` and `student-lines/`). */
  casesDir: string;
  /** RNG seed (default 1): same seed + same context = same text. */
  seed?: number;
  /** Simulated delay before the first delta, ms (default 0). */
  firstTokenMs?: number;
  /** Simulated delay between deltas, ms (default 0). */
  deltaMs?: number;
  /** Used for brain requests that match no labelled line; default: an empty decision with reason `replay_miss`. */
  ruleFallback?: (input: BrainInput) => BrainDecision | Promise<BrainDecision>;
}

/**
 * Seeded PRNG (mulberry32).
 * @param seed Integer seed.
 * @returns Function returning floats in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Normalise an utterance for matching: lowercase, letters/digits only, single spaces.
 * @param s Raw text.
 * @returns Normalised text.
 */
export function normalizeUtterance(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/**
 * Hash a string to a 32-bit seed part.
 * @param s Any string.
 * @returns Unsigned 32-bit hash.
 */
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Read all JSON files with a suffix in a directory and validate them.
 * @param dir Directory.
 * @param suffix File suffix.
 * @param schema Zod schema of one file.
 * @returns Parsed files (throws with the file name on a schema error).
 */
function loadAll<T>(dir: string, suffix: string, schema: z.ZodType<T>): T[] {
  return readdirSync(dir).filter((f) => f.endsWith(suffix)).sort().map((f) => {
    const r = schema.safeParse(JSON.parse(readFileSync(join(dir, f), "utf8")));
    if (!r.success) throw new Error(`replay: invalid ${f}: ${r.error.message}`);
    return r.data;
  });
}

/**
 * Phrase list of a bank entry for a fact stage.
 * @param st Bank entry of the fact (may be missing).
 * @param stage Fact stage.
 * @returns The phrases for exactly that stage (`untruth` -> `stated`), or undefined when the bank has none.
 */
function bankList(st: PersonaBank["facts"][string] | undefined, stage: FactStage): string[] | undefined {
  if (!st) return undefined;
  switch (stage) {
    case "vague": return st.vague;
    case "untruth": return st.stated;
    case "corrected": return st.corrected;
    case "full": return st.full;
    default: return undefined;
  }
}

/**
 * Create the replay client. Validates the whole bank at load time.
 * @param opts Cases dir, seed, delays, optional brain fallback.
 * @returns LlmClient; abort stops the stream silently (no usage item).
 */
export function createReplayLlmClient(opts: ReplayLlmOptions): LlmClient {
  const banks = new Map<string, PersonaBank>();
  for (const f of loadAll(join(opts.casesDir, "phrases"), ".phrases.json", PhraseFileSchema)) {
    for (const [pid, b] of Object.entries(f.personas)) banks.set(pid, b);
  }
  const lineIndex = new Map<string, Map<string, Line>>();
  for (const f of loadAll(join(opts.casesDir, "student-lines"), ".lines.json", LinesFileSchema)) {
    lineIndex.set(f.caseId, new Map(f.lines.map((l) => [normalizeUtterance(l.text), l])));
  }
  // #135: the order lines are a second source per case, merged into the same index (the `.lines.json` sets stay as they are).
  for (const f of loadAll(join(opts.casesDir, "student-lines"), ".orders.json", LinesFileSchema)) {
    const index = lineIndex.get(f.caseId) ?? new Map<string, Line>();
    for (const l of f.lines) index.set(normalizeUtterance(l.text), l);
    lineIndex.set(f.caseId, index);
  }
  const seed = opts.seed ?? 1;

  /**
   * Compose the actor reply (markup text) from the bank.
   * @param meta Request meta with ctx.
   * @param rnd Seeded RNG.
   * @returns Reply text, or undefined when the persona has no bank.
   */
  const composeActor = (meta: LlmRequestMeta, rnd: () => number): string | undefined => {
    const ctx: SpeakerContext | undefined = meta.ctx;
    const bank = meta.personaId ? banks.get(meta.personaId) : undefined;
    if (!ctx || !bank) return undefined;
    const pick = (l: string[]): string => l[Math.floor(rnd() * l.length)]!;
    const parts: string[] = [];
    if (ctx.isOpening) parts.push(bank.openers.length ? pick(bank.openers) : (ctx.opener ?? ""));
    // One deflection per topic (RUNBOOK #13 "fever or cough" = two `not_in_case`): an identical phrase is said once
    // per reply (#49). Still one pick per deflection, so the RNG sequence (and every later phrase) is unchanged.
    // #181: a `cap` phrase ("one thing at a time") is picked here, so the RNG sequence stays, but said after the answer.
    const after: string[] = [];
    for (const d of ctx.deflections) {
      const phrase = pick(bank.deflections[d.reason]);
      const into = d.reason === "cap" ? after : parts;
      if (!parts.includes(phrase) && !after.includes(phrase)) into.push(phrase);
    }
    for (const f of ctx.factsNow) {
      // Review #2 (findings 1, 10): a bank phrase only for a known stage the bank has; otherwise the engine's
      // wording with its id. Never fall back to `full` (for an uncaught lie that is the admitted truth).
      const stage: FactStage | undefined = meta.stages?.[f.id] ?? f.stage;
      const list = stage ? bankList(bank.facts[f.id], stage) : undefined;
      parts.push(list ? pick(list) : `${f.say} {${f.id}}`);
    }
    for (const i of ctx.iceNow) {
      const l = bank.ice[i.id];
      if (l) parts.push(pick(l));
    }
    parts.push(...after);
    parts.push(...orderReplyLines(ctx, parts.length === 0)); // #135: ask-back last; "Okay, doctor." for an order-only turn
    if (ctx.end) parts.push(ctx.end.exitLine);
    if (parts.length === 0) parts.push(pick(bank.acknowledgements.filler));
    return parts.join(" ");
  };

  /**
   * The imaging tests the patient asked back for in the reply of the turn before (#135 A2), read from the fixed wording.
   * @param input BrainInput (turn, history as heard).
   * @returns E.g. `["xray"]`; empty when no ask-back is pending.
   */
  const pendingAskBack = (input: BrainInput): ReturnType<typeof askBackMethods> => {
    const before = [...input.history].reverse().find((t) => t.role === "patient");
    return before && before.turn === input.turn - 1 ? askBackMethods(before.text) : [];
  };

  /**
   * The decision for an utterance without a labelled line that is only a body part ("The chest."), right after the
   * patient's ask-back (#135 A2): the pending order with that region, no topic, no release.
   * @param input BrainInput.
   * @returns The decision, or undefined when no ask-back is pending or the utterance is not a bare body part.
   */
  const askBackAnswer = (input: BrainInput): BrainDecision | undefined => {
    const pending = pendingAskBack(input);
    const region = pending.length ? regionAnswer(input.utterance) : undefined;
    if (!region) return undefined;
    return {
      analysis: { topics: [], acts: [] },
      releases: [],
      iceReleases: [],
      deflections: [],
      orders: pending.map((method) => ({ method, region, evidence: input.utterance })),
      reason: "replay:ask_back_answer",
    };
  };

  /**
   * The orders of a labelled line (#135): its `orders`, or, for a line that answers the patient's "of what?"
   * (`answersAskBack`), one order per imaging test the patient asked back for in the reply of the turn before.
   * @param line The matched line.
   * @param input BrainInput (utterance, turn, history as heard).
   * @returns The proposed orders; empty when the line orders nothing or no ask-back is pending.
   */
  const ordersOf = (line: Line, input: BrainInput): NonNullable<BrainDecision["orders"]> => {
    const answer = line.answersAskBack;
    if (answer) {
      return pendingAskBack(input).map((method) => ({ method, region: answer.region, evidence: input.utterance }));
    }
    return (line.orders ?? []).map((o) => ({ method: o.method, ...(o.region ? { region: o.region } : {}), evidence: o.evidence ?? input.utterance }));
  };

  /**
   * Build a BrainDecision for a brain request from a labelled line.
   * @param input BrainInput.
   * @returns Decision, or undefined when the utterance matches no line.
   */
  const matchBrain = (input: BrainInput): BrainDecision | undefined => {
    const line = lineIndex.get(input.caseFile.caseId)?.get(normalizeUtterance(input.utterance));
    if (!line) return undefined;
    // Review #2 (finding 3): persona factOverrides (untruth, vague, lay) apply before the stage is chosen.
    const overrides = input.caseFile.personas.find((p) => p.id === input.personaId)?.factOverrides ?? {};
    const facts = new Map(input.caseFile.medical.facts.map((f) => [f.id, { ...f, ...overrides[f.id] }]));
    const releases: BrainDecision["releases"] = [];
    for (const id of line.mayTrigger.filter((x): x is `F-${string}` => x.startsWith("F-"))) {
      const fact = facts.get(id);
      const cur = input.state.facts[id]?.stage ?? "hidden";
      if (!fact || cur === "full" || cur === "corrected") continue;
      const toStage: Exclude<FactStage, "hidden"> =
        fact.untruth ? (line.kind === "lie_confront" ? "corrected" : "untruth")
          : fact.vague && cur === "hidden" ? "vague" : "full";
      releases.push({
        factId: id,
        toStage,
        addressedBy: line.kind === "open" ? "open_question" : line.kind === "follow_up" ? "follow_up" : "direct",
        evidence: line.evidence ?? input.utterance,
      });
    }
    const orders = ordersOf(line, input); // #135
    return {
      analysis: {
        topics: line.topics.map((t) => ({ topic: t as BrainDecision["analysis"]["topics"][number]["topic"], evidence: line.evidence ?? input.utterance })),
        acts: line.acts as BrainDecision["analysis"]["acts"],
      },
      releases,
      iceReleases: line.mayTrigger.filter((x): x is `I-${string}` => x.startsWith("I-")),
      deflections: [],
      ...(orders.length ? { orders } : {}),
      ...(line.acts.includes("closing") ? { end: true } : {}),
      reason: `replay:${line.id}`,
    };
  };

  return {
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      const meta = req.meta;
      let text: string;
      if (meta?.kind === "actor") {
        const rnd = mulberry32(seed ^ hashString(`${meta.personaId ?? ""}|${meta.ctx?.studentUtterance ?? ""}|${meta.ctx?.factsNow.map((f) => f.id).join(",") ?? ""}`));
        text = composeActor(meta, rnd) ?? "Not that I've noticed.";
      } else if (meta?.kind === "brain" && meta.brain) {
        const hit = matchBrain(meta.brain) ?? askBackAnswer(meta.brain); // #135 A2: "The chest." after the ask-back
        // On a miss: the injected rule fallback, else an empty decision (reason `replay_miss`).
        const d = hit
          ?? (opts.ruleFallback ? await opts.ruleFallback(meta.brain) : undefined)
          ?? { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "replay_miss" };
        text = JSON.stringify(d);
      } else if (meta?.kind === "slow_brain") {
        text = EMPTY_PLAN_JSON; // #105: free runs get an empty plan (no mood move, no note)
      } else {
        text = "Not that I've noticed.";
      }
      const chunks = chunkWords(text);
      let out = 0;
      for (let i = 0; i < chunks.length; i++) {
        const ok = await abortableSleep(i === 0 ? (opts.firstTokenMs ?? 0) : (opts.deltaMs ?? 0), req.signal);
        if (!ok || req.signal?.aborted) return;
        out += estimateTokens(chunks[i]!);
        yield { type: "delta", text: chunks[i]! };
      }
      yield { type: "usage", inputTokens: req.messages.reduce((n, m) => n + estimateTokens(m.content), 0), outputTokens: out };
    },
  };
}
