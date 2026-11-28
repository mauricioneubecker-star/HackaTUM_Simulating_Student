/**
 * Turn log line v0.2 (DRAFT; contract section 0.2.1): CONTRACTS.md §3.
 *
 * One JSON object per patient turn, JSON Lines, one file per session:
 * logs/<YYYY-MM-DD>/<sessionId>.jsonl (gitignored). Written by whoever runs
 * the engine (agent, server text mode, CLI, eval). These logs are our eval data.
 */

import type { FactId, IceId, PersonaId, QuestionTopic } from "./case.js";
import type {
  AffectState,
  CommitResult,
  Deflection,
  FactStage,
  PatientReply,
  ReplyResult,
  SessionSnapshot,
  SpokenReport,
  StudentAct,
} from "./runtime.js";
import type { SessionMode, TurnLatency } from "./protocol.js";

export interface TurnLogLine {
  v: "0.2";
  /** ISO timestamp when the line was written. */
  ts: string;
  sessionId: string;
  caseId: string;
  personaId: PersonaId;
  mode: SessionMode | "cli" | "eval";
  /** Engine implementation and git commit, e.g. "engine@3f2a1c". */
  engine: string;
  models: { speaker: string; analyzer?: string; stt?: string; tts?: string };
  turn: number;
  /** Final student transcript (empty for turn 0). */
  student: string;
  /** Raw Speaker markup as generated. */
  patientRaw: string;
  /** Clean text the student actually heard. */
  patientHeard: string;
  interrupted: boolean;
  topics: QuestionTopic[];
  acts: StudentAct[];
  analyzer: "rules" | "llm" | "rules+llm";
  /** Released by the plan this turn. */
  released: { id: FactId; toStage: Exclude<FactStage, "hidden">; because: string }[];
  /** Actually heard (after commit). */
  revealed: { id: FactId; stage: Exclude<FactStage, "hidden"> }[];
  iceRevealed: IceId[];
  deflections: Deflection[];
  rapport: number;
  affect: AffectState;
  ttsInstructions?: string;
  latency: TurnLatency;
  tokens: { speakerIn: number; speakerOut: number; speakerCached?: number; analyzerIn?: number; analyzerOut?: number };
  /** Free-form events, e.g. "analyzer_timeout", "autocommit", "stt_empty". */
  events: string[];
}

/** Writes TurnLogLines as JSONL (since §3 0.2.1). Implemented by `createTurnLogger` in @vip/engine (T-CM2). */
export interface TurnLogger {
  /** Append one line (non-blocking). @param line The turn's log line. */
  write(line: TurnLogLine): void;
  /** Flush and close the file. @returns Resolves when everything is on disk. */
  close(): Promise<void>;
}

/** Signature of `createTurnLogger` exported by @vip/engine: file = `${dir}/<YYYY-MM-DD>/<sessionId>.jsonl`. */
export type CreateTurnLogger = (opts: { dir: string; sessionId: string }) => TurnLogger;

/** Arguments of `buildTurnLogLine` exported by @vip/engine: the one place that maps engine results → TurnLogLine. */
export interface BuildTurnLogLineArgs {
  mode: TurnLogLine["mode"];
  engine: string;
  models: TurnLogLine["models"];
  snapshot: SessionSnapshot;
  student: string;
  reply: PatientReply;
  result: ReplyResult;
  spoken: SpokenReport;
  commit: CommitResult;
  latency: TurnLatency;
  events?: string[];
}

/** Signature of `buildTurnLogLine` exported by @vip/engine. */
export type BuildTurnLogLine = (args: BuildTurnLogLineArgs) => TurnLogLine;
