/**
 * Turn log line v0.2 (line format `v: "0.2"`): CONTRACTS.md §3.
 * Current contract version and status: see coordination/CONTRACTS.md §3.
 *
 * One JSON object per patient turn, JSON Lines, one file per session:
 * logs/<YYYY-MM-DD>/<sessionId>.jsonl (gitignored). Written by whoever runs
 * the engine (agent, server text mode, CLI, eval). These logs are our eval data.
 */

import type { DiagnosticMethod, FactId, IceId, ImagingRegion, MvpBehaviour, Ocean, PersonaId, QuestionTopic } from "./case.js";
import type {
  AffectState,
  StageIntent,
  CommitResult,
  Deflection,
  FactStage,
  PatientReply,
  ReplyResult,
  SessionSnapshot,
  SpokenReport,
  StudentAct,
} from "./runtime.js";
import type { SessionMode, TurnLatency, VoicePipeline } from "./protocol.js";

/**
 * Optional parts of a `BrainDecision` that `BrainLog.parts` can name (since §3 0.2.16, #102). `lie` was removed in
 * §3 0.3.0 (#104, D-CM69): lines written before it may still name `lie` in `parts` and carry `director.brain.lie`;
 * readers ignore both.
 */
export type BrainPart = "appraisal" | "direction" | "end" | "deflections" | "iceReleases";

/**
 * What the LLM brain actually proposed this turn and what the guard did with it (since §3 0.2.16, #102), for
 * evaluating whether the model uses its optional output fields. Log / tutor only: nothing here reaches the
 * SpeakerContext or the actor.
 */
export interface BrainLog {
  /**
   * Optional parts the model sent, after the parser's leniency and before the guard. `deflections` and
   * `iceReleases` only when non-empty; `end` when the model sent the key (true or false).
   */
  parts: BrainPart[];
  /** Appraisal deltas as proposed, before clamping (`director.appraisal` holds the applied ones). */
  appraisalRaw?: Partial<Record<"anxiety" | "irritation" | "sadness" | "pain" | "embarrassment" | "rapport", number>>;
  /** The proposed stage direction; `kept` is false when the guard dropped it (e.g. event `direction_dropped_leak`). */
  direction?: { intent: StageIntent; kept: boolean };
  /** `proposed` = the model said the encounter ends; `honoured` = an end trigger also fired and the plan ends. */
  end?: { proposed: boolean; honoured: boolean };
  /** The brain's reason cut to 160 characters. Log / tutor only, never sent to the actor. */
  reason?: string;
  /**
   * Since §3 0.2.19 (#120): the raw brain answer text (cut to 1500 chars), only in `mode: "eval"` lines, to diagnose
   * `brain_lenient:*` drops. Log only: never in the SpeakerContext or any student-facing path.
   */
  raw?: string;
}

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
  /** Since §3 0.2.5, voice only: which voice pipeline ran (grouping key of `npm run latency`). Absent in text / cli / eval. */
  pipeline?: VoicePipeline;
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
  analyzer: "rules" | "llm" | "rules+llm" | "llm_timeout";
  /**
   * Since §3 0.2.3 (D-CM15), optional: the TurnAnalysis extras of this turn and the Reflection applied at its
   * start (after guards), for eval and debrief. Absent with `director: "rules"`.
   */
  director?: {
    /**
     * Since §3 0.2.4 (D-CM16, Stage 1), optional: who produced this turn's plan. `llm` = brain decision (guarded),
     * `rules` = rule Director by choice (`director: "rules"`), `fallback` = brain timeout / invalid JSON, rule
     * Director used (event `brain_fallback`).
     */
    source?: "llm" | "rules" | "fallback";
    /** Since §3 0.2.16 (#102), only with `source: "llm"`: what the brain proposed and what the guard did with it. */
    brain?: BrainLog;
    /** Appraisal deltas actually applied (after clamping). */
    appraisal?: Partial<Record<"anxiety" | "irritation" | "sadness" | "pain" | "embarrassment" | "rapport", number>>;
    /** The student challenged this untruth fact (after the engine's check). */
    challenge?: { factId: FactId; strength: "probe" | "confront" };
    /**
     * Since §3 0.2.20 (#105), only with `SLOW_BRAIN=on`, on turns where a slow-brain call finished or its plan was first
     * applied: the call's model, latency (separate from the fast brain's), token usage and the plan (or the error).
     */
    slowBrain?: {
      /** Turn after which the call started. */
      fromTurn: number;
      model: string;
      /** Wall time of the slow call, ms (not part of any fast-brain latency). */
      latencyMs: number;
      usage?: { inputTokens: number; outputTokens: number; cachedTokens?: number };
      plan?: {
        moodTarget?: Partial<Record<"anxiety" | "irritation" | "sadness" | "pain" | "embarrassment", number>>;
        note?: string;
        improvised?: { key: string; value: string }[];
      };
      /**
       * Error code (`timeout`, `llm_error`, `invalid_json`, `schema`, `aborted`) when there is no plan; #159: `stale`
       * when the plan arrived more than 3 turns after its call started and was dropped.
       */
      error?: string;
      /** True when the plan guides this turn. */
      applied: boolean;
    };
    /** Summary of the applied Reflection (from the previous turn's commit); absent if not ready or empty. */
    reflection?: {
      intent?: string;
      note?: string;
      lieStance?: Record<FactId, "maintain" | "waver" | "admit">;
      memoryAdded?: number;
      /** Turn whose commit started this reflection. */
      fromTurn: number;
    };
  };
  /** Released by the plan this turn. */
  released: { id: FactId; toStage: Exclude<FactStage, "hidden">; because: string }[];
  /** Actually heard (after commit). */
  revealed: { id: FactId; stage: Exclude<FactStage, "hidden"> }[];
  iceRevealed: IceId[];
  /**
   * Since §3 0.3.7 (#218): the ICE items the plan released this turn (ids, plan order), heard or not; `iceRevealed` holds
   * the heard ones only. Written on every line since then (empty when none); absent in older lines.
   */
  iceReleased?: IceId[];
  deflections: Deflection[];
  rapport: number;
  affect: AffectState;
  ttsInstructions?: string;
  /** TTS voice id the reply was synthesised with (the persona's; one value for the whole session, so a change between turns shows a voice bug). */
  ttsVoice?: string;
  latency: TurnLatency;
  tokens: { speakerIn: number; speakerOut: number; speakerCached?: number; analyzerIn?: number; analyzerOut?: number };
  /**
   * Since §3 0.2.17 (#103), optional (absent when empty): facts / ICE items whose topic the student asked this turn but
   * that were not released, with the reason. Built by the Encounter from the plan, the case rules, the snapshot and the
   * turn's `release_blocked:*` events; at most `WITHHELD_MAX` entries. Not-in-case topics are not listed (see `deflections`).
   */
  withheld?: WithheldEntry[];
  /** Since §3 0.3.5 (#213), voice only, absent when no filler played: which reaction filler played and when. */
  filler?: FillerLog;
  /**
   * Since §3 0.3.6 (#218), optional: the speculative speaker's outcome this turn (`SPECULATIVE_SPEAKER=on`); absent when
   * no speculation ran (switch off, rules path, opener, breaker off, a Speaker without fingerprint).
   */
  speculation?: SpeculationLog;
  /**
   * Free-form events, e.g. "analyzer_timeout", "autocommit", "stt_empty"; since 0.2.3 also
   * "direction_dropped_leak", "memory_dropped_leak", "reflection_skipped" (not ready), "reflection_failed"
   * (the reflection events are Stage 2 since D-CM16); since 0.2.4 (D-CM16, Stage 1) also "brain_fallback" (brain
   * timeout / invalid JSON, rule Director used) and "release_blocked:<factId>:<rule>" (a brain-proposed release
   * the hard case rules blocked; `<rule>` names the rule, e.g. "no_trigger", "rapport_gate", "illegal_step",
   * "cap", "unknown_id", "caught_when", "not_in_case"), "topic_dropped_no_evidence:<topic>"; since 0.2.7 (T-CM22,
   * actor-text monitor) also "out_of_role", "diagnosis_term:<conditionId>", "banned_term:<factId>" and
   * "leak_suspect:<factId>" (the engine's marker-free commit rule emits the same name: dedupe at commit); since
   * 0.2.8 (D-CM30 / D-CM32, #46) also "flag:<kind>" (`kind` = "meta_probe" | "role_swap": the TurnFlagger caught a
   * story-layer bypass; that turn releases nothing and gets a `meta_probe` deflection), "brain_error:<code>",
   * "topic_dropped_unknown:<topic>", "deflection_dropped:<topic>:<reason>", "direction_ref_dropped:<id>" and
   * "end_ignored_no_trigger" (since 0.2.18, #116, also "deflection_redundant:<topic>:not_in_case": a `not_in_case` for a topic the engine already answers) (brain guard; brain ids / tokens that fail the id shape are logged as "?"); since 0.2.9
   * (D-CM33 b, #49) also "canary_leak" (the actor's output contained the session's canary marker; the sentence
   * holding it was cut before it was spoken, `patientRaw` keeps it for the audit).
   * Since §3 0.2.10 (D-CM38, #53), "social_history_topic:<topic>" logs narrow keyword mentions only;
   * supported/negated mentions may match. It is not an invention verdict and never changes a release, direction or speech.
   * Since §3 0.2.11 (#71), "stage_coerced:<factId>:<proposed>><next>": the brain guard replaced a valid but
   * out-of-order proposed stage with the fact's one legal next stage before the release checks (done facts stay
   * "release_blocked:<factId>:illegal_step").
   * Since §3 0.2.12 (#80, T-CM42): "rule_floor:<id>" (a teaching-point fact or ICE item the brain did not propose
   * but the rule policy releases this turn on the same guarded analysis; the guard added it within the caps, never
   * on a flagged turn); "brain_error:schema:<path>" (a schema rejection now names the sanitised path of its first
   * failing issue, e.g. "releases.0.toStage", "root"); "brain_lenient:<path>" (the brain parser stripped an unknown
   * key or dropped an invalid optional part instead of rejecting the decision: `lie`, `appraisal` or one delta,
   * `direction` or its `refs`, `end`, `reason`, one analysis topic / act, one deflection).
   * Since §3 0.2.14 (#83): "brain_early" (the brain decision was resolved from the streamed JSON prefix as soon as
   * the top-level `reason` key started; the decision equals the full parse except `reason`, which is then "").
   * Since §3 0.2.15 (#91 R4): "brain_lenient:<path>=<value>" (one invalid release / ICE release item dropped, the
   * others kept; `<value>` = the bad value sanitised to [a-z_]{1,12}, absent when not a string), e.g.
   * "brain_lenient:releases.0.toStage=done".
   */
  events: string[];
}

/**
 * Since §3 0.3.6 (#218, D-CM113): what the speculative speaker did on one turn. Field names and counts only, never text.
 */
export interface SpeculationLog {
  /**
   * `kept` = the reply spoken is the one started on the rule plan (equal requests); `mismatch` = the final request
   * differed, the speculation was dropped and the Speaker called again; `aborted` = the turn was aborted before the
   * verdict; `error` = the speculative call failed (the Speaker was called again).
   */
  outcome: "kept" | "mismatch" | "aborted" | "error";
  /** The predicate in force (`EngineConfig.speculativeSpeaker.strictness`). */
  strictness: "neutral-direction-ignored" | "strict";
  /**
   * `mismatch`: the request parts that differed, by name (`releases`, `deflections`, `ice`, `end`, `orders`,
   * `affect`, `direction`, another `SpeakerContext` key, or `other`). Names only, never values. Since §3 0.3.8 also on
   * `aborted` / `error` when the final request differed too: such a turn would have missed anyway and counts as a
   * miss (breaker, hit rate); without `diff` an aborted / failed turn counts neither way.
   */
  diff?: string[];
  /**
   * Since §3 0.3.8, `kept` only: the final plan had a `neutral` stage direction that the predicate
   * (`neutral-direction-ignored`) left out, so the actor spoke without it.
   */
  directionIgnored?: true;
  /** Not `kept`: tokens of the dropped speculative call (drained to its end), when it had ended by the reply's end. */
  wasted?: { inputTokens: number; outputTokens: number; cachedTokens?: number };
}

/**
 * Since §3 0.3.5 (#213, D-CM101): the reaction filler ("Hm.", "Oh—") of a voice turn. Fillers are content-free, so the
 * phrase is logged as is.
 */
export interface FillerLog {
  /** Which kind of sound was chosen: `hesitant`, `thinking`, `quick` or `emotional`. */
  category: "hesitant" | "thinking" | "quick" | "emotional";
  /** The phrase that played. */
  phrase: string;
  /** Why it played: the rule that chose it, e.g. `sensitive`, `open`, `closed`, `stirred`, `lie_tell`, `slow_turn`, `fallback`. */
  reason: string;
  /** When it started, ms after the student stopped speaking (t0). */
  startMs: number;
}

/** Max entries of `TurnLogLine.withheld` per turn. */
export const WITHHELD_MAX = 10;

/**
 * Why an asked item was not released (since §3 0.2.17): `no_trigger` (asked, but no trigger fired, or the next stage
 * needs a later follow-up), `rapport_gate` (rapport below the item's gate), `already_told` (nothing left to release),
 * `blocked:<rule>` (the brain guard blocked a proposed release: `release_blocked:<id>:<rule>` event, e.g.
 * `blocked:illegal_step`, `blocked:cap`).
 */
export type WithheldWhy = "no_trigger" | "rapport_gate" | "already_told" | `blocked:${string}`;

/** One asked-but-withheld item of a turn (since §3 0.2.17). */
export interface WithheldEntry {
  /** Fact id (`F-…`) or ICE id (`I-…`). */
  id: FactId | IceId;
  /** The asked topic that points at this item. */
  topic: QuestionTopic;
  why: WithheldWhy;
}

/**
 * Session start / end line (since §3 0.2.17, #103), same JSONL file as the turn lines. `kind: "session"` tells it
 * apart (every reader of a turn-log file skips lines with a `kind`). Written by the Encounter: `phase: "start"` when
 * `open()` starts, `phase: "end"` in `close()`. Never contains keys or secrets: `switches` holds only allowlisted
 * non-secret setting names.
 */
export type SessionLogLine = SessionStartLine | SessionEndLine;

/** Fields both session lines share. */
interface SessionLineBase {
  v: "0.2";
  kind: "session";
  /** ISO timestamp. */
  ts: string;
  sessionId: string;
  caseId: string;
  personaId: PersonaId;
  mode: TurnLogLine["mode"];
}

/** First line of a session file: what was run. */
export interface SessionStartLine extends SessionLineBase {
  phase: "start";
  /** `engine@<git sha>` (same as `TurnLogLine.engine`). */
  engine: string;
  pipeline?: VoicePipeline;
  /** The persona's OCEAN (when the case has it) and behaviour. */
  personality: { ocean?: Ocean; behaviour: MvpBehaviour };
  /** Non-secret switches in force (DIRECTOR, SPEAKER, LLM_MODE, models, STT_* / VAD_* ...); allowlisted by the caller. */
  switches: Record<string, string | number | boolean>;
}

/** Last line of a session file: how it went. */
export interface SessionEndLine extends SessionLineBase {
  phase: "end";
  /** `end_trigger` | `user` | `timeout` | `error`, or `closed` when the session was closed without an end. */
  reason: "end_trigger" | "user" | "timeout" | "error" | "closed";
  /** Turn lines written (the opener, turn 0, included). */
  turns: number;
  /** Milliseconds from `open()` to the end line. */
  durationMs: number;
  /** Event counts over the session's turn lines. */
  counts: { brain_fallback: number; stt_dropped: number; release_blocked: number };
}

/**
 * One diagnostic order (OD-10 / D-CM45, D-CM50, #77; since §3 0.2.13). Written to the same JSONL file as the
 * session's `TurnLogLine`s, one line per order, at the time of the order. `kind: "order"` tells it apart: a
 * `TurnLogLine` has no `kind`, and every reader of a turn-log file skips lines that have one.
 */
export interface OrderLogLine {
  v: "0.2";
  kind: "order";
  /** ISO timestamp of the order. */
  ts: string;
  sessionId: string;
  caseId: string;
  personaId: PersonaId;
  mode: TurnLogLine["mode"];
  /** The engine's turn counter when the order was made (0 before the first student turn). */
  turn: number;
  method: DiagnosticMethod;
  /** Whether the case defines a result for this method. The result itself is not logged (look it up in the case). */
  available: boolean;
  /**
   * X-ray / MRI: the region of the result (`DiagnosticResult.region`): the region the student ordered, or the region
   * of the case entry that answered an order without one. Absent when neither exists. Since §3 0.2.20 (#132).
   */
  region?: ImagingRegion;
  /**
   * How the case rates this order (`medical.diagnostics.indications`; not listed = "not_relevant"), for imaging with
   * the `region` above. Absent when the case has no `indications` list. Tutor data for the debrief, never sent to the student. Since §3 0.2.20 (#132).
   */
  indication?: "must" | "plausible" | "not_relevant";
  /** How the order was placed: the order menu or the doctor's words. Since §3 0.2.20 (#132). */
  source?: "button" | "speech";
}

/** Writes TurnLogLines as JSONL (since §3 0.2.1). Implemented by `createTurnLogger` in @vip/engine (T-CM2). */
export interface TurnLogger {
  /** Append one line (non-blocking). @param line The turn's log line. */
  write(line: TurnLogLine): void;
  /**
   * Append one order line (non-blocking). Optional since §3 0.2.13, so existing loggers and test fakes keep
   * compiling; the Encounter calls it when present. @param line The order's log line.
   */
  writeOrder?(line: OrderLogLine): void;
  /**
   * Append one session start / end line (non-blocking). Optional since §3 0.2.17, like `writeOrder`; the Encounter
   * calls it when present. @param line The session line.
   */
  writeSession?(line: SessionLogLine): void;
  /** Flush and close the file. @returns Resolves when everything is on disk. */
  close(): Promise<void>;
}

/** Signature of `createTurnLogger` exported by @vip/engine: file = `${dir}/<YYYY-MM-DD>/<sessionId>.jsonl`. */
export type CreateTurnLogger = (opts: { dir: string; sessionId: string }) => TurnLogger;

/** Arguments of `buildTurnLogLine` exported by @vip/engine: the one place that maps engine results → TurnLogLine. */
export interface BuildTurnLogLineArgs {
  mode: TurnLogLine["mode"];
  engine: string;
  /** Since §3 0.2.5: voice pipeline, copied to `TurnLogLine.pipeline`. */
  pipeline?: TurnLogLine["pipeline"];
  models: TurnLogLine["models"];
  snapshot: SessionSnapshot;
  student: string;
  reply: PatientReply;
  result: ReplyResult;
  spoken: SpokenReport;
  commit: CommitResult;
  latency: TurnLatency;
  events?: string[];
  /** Since §3 0.2.6: copied to `TurnLogLine.director` when present (from `ReplyResult.director`). */
  director?: TurnLogLine["director"];
  /** Since §3 0.2.17: copied to `TurnLogLine.withheld` when non-empty. */
  withheld?: TurnLogLine["withheld"];
  /** Since §3 0.3.5: copied to `TurnLogLine.filler` when present. */
  filler?: TurnLogLine["filler"];
}

/** Signature of `buildTurnLogLine` exported by @vip/engine. */
export type BuildTurnLogLine = (args: BuildTurnLogLineArgs) => TurnLogLine;
