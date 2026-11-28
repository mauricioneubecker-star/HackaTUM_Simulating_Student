import { countSentences, findJargon } from "../lexicon.js";
import { validId } from "./analysisTypes.js";
import type { BenchTranscript } from "./types.js";

export interface Distribution {
  n: number;
  median: number | null;
  p90: number | null;
}

export const QUESTION_FORMS = ["wh_prompt", "auxiliary", "other", "none"] as const;
export type QuestionForm = typeof QUESTION_FORMS[number];

export interface Measurements {
  patientTurns: number;
  patientWords: number;
  words: number[];
  sentences: number[];
  distinctJargonHits: number;
  disfluencies: number;
  hedges: number;
  responseGapsMs: number[];
  patientDurationsMs: number[];
  questionWords: Record<QuestionForm, number[]>;
}

/** Linear interpolation at (n - 1) * q; empty samples remain missing, not zero. */
export function distribution(values: readonly number[]): Distribution {
  if (values.some((value) => !Number.isFinite(value))) throw new Error("Distribution values must be finite");
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (q: number): number | null => {
    if (!sorted.length) return null;
    const position = (sorted.length - 1) * q;
    const lower = Math.floor(position);
    const left = sorted[lower]!;
    return left + (sorted[Math.ceil(position)]! - left) * (position - lower);
  };
  return { n: sorted.length, median: quantile(0.5), p90: quantile(0.9) };
}

export function countWords(text: string): number {
  return [...new Intl.Segmenter("en", { granularity: "word" }).segment(text)].filter((part) => part.isWordLike).length;
}

/** A lexical surface-form heuristic, not a clinical open/closed question classifier. */
export function questionForm(text: string | undefined): QuestionForm {
  const question = text?.trim();
  if (!question) return "none";
  if (/^(?:what|where|when|why|who|which|how)\b|^(?:tell me|describe|explain)\b/iu.test(question)) return "wh_prompt";
  if (/^(?:do|does|did|is|are|was|were|have|has|had|can|could|would|will|may|shall|should)\b/iu.test(question)) return "auxiliary";
  return "other";
}

const DISFLUENCIES = /(?<![\p{L}\p{N}])(?:you know|I mean|um|uh|erm|er)(?![\p{L}\p{N}])/giu;
const HEDGES = /(?<![\p{L}\p{N}])(?:I think|I guess|maybe|perhaps|possibly|sort of|kind of|a bit|a little)(?![\p{L}\p{N}])/giu;

/** Validate the fields consumed by these metrics without changing shared runtime contracts. */
export function validateBenchTranscript(value: unknown): asserts value is BenchTranscript {
  if (!value || typeof value !== "object") throw new Error("Expected a benchmark transcript");
  const row = value as Record<string, unknown>;
  if (typeof row.source !== "string" || !["primock57", "fareez", "aci-bench", "vip"].includes(row.source) || !validId(row.id) ||
      typeof row.licence !== "string" || !row.licence.trim() || !Array.isArray(row.turns)) {
    throw new Error("Invalid benchmark source, id, licence or turns");
  }
  for (const key of ["caseId", "personaId"] as const) {
    if (row[key] !== undefined && !validId(row[key])) throw new Error(`Invalid benchmark ${key}`);
  }
  if (row.source === "vip" && (!validId(row.caseId) || !validId(row.personaId))) throw new Error("VIP transcript needs caseId and personaId");
  if (row.source === "vip" && (!(row.personaId as string).startsWith("P-") || (row.personaId as string).length <= 2)) {
    throw new Error("Invalid VIP personaId prefix");
  }
  for (const value of row.turns) {
    if (!value || typeof value !== "object") throw new Error("Invalid benchmark turn");
    const turn = value as Record<string, unknown>;
    if (typeof turn.role !== "string" || !["clinician", "patient"].includes(turn.role) || typeof turn.text !== "string") {
      throw new Error("Invalid benchmark role/text");
    }
    for (const key of ["startMs", "endMs"] as const) {
      if (turn[key] !== undefined && (typeof turn[key] !== "number" || !Number.isFinite(turn[key]) || turn[key] < 0)) {
        throw new Error(`Invalid benchmark ${key}`);
      }
    }
    if (typeof turn.startMs === "number" && typeof turn.endMs === "number" && turn.endMs < turn.startMs) {
      throw new Error("Benchmark turn ends before it starts");
    }
  }
}

/** Identical text/timing measurement for all sources; only genuine supplied interval bounds are used. */
export function measureTranscript(transcript: BenchTranscript): Measurements {
  validateBenchTranscript(transcript);
  const result: Measurements = {
    patientTurns: 0, patientWords: 0, words: [], sentences: [], distinctJargonHits: 0, disfluencies: 0, hedges: 0,
    responseGapsMs: [], patientDurationsMs: [], questionWords: { wh_prompt: [], auxiliary: [], other: [], none: [] },
  };
  const speech = transcript.turns.filter((turn) => turn.text.trim());
  for (const [index, turn] of speech.entries()) {
    if (turn.role !== "patient") continue;
    const words = countWords(turn.text);
    result.patientTurns++;
    result.patientWords += words;
    result.words.push(words);
    result.sentences.push(countSentences(turn.text));
    result.distinctJargonHits += findJargon(turn.text).length;
    result.disfluencies += [...turn.text.matchAll(DISFLUENCIES)].length;
    result.hedges += [...turn.text.matchAll(HEDGES)].length;
    const previous = speech[index - 1];
    result.questionWords[questionForm(previous?.role === "clinician" ? previous.text : undefined)].push(words);
    if (turn.startMs !== undefined && turn.endMs !== undefined) result.patientDurationsMs.push(turn.endMs - turn.startMs);
    if (previous?.role === "clinician" && previous.endMs !== undefined && turn.startMs !== undefined) {
      result.responseGapsMs.push(turn.startMs - previous.endMs);
    }
  }
  return result;
}
