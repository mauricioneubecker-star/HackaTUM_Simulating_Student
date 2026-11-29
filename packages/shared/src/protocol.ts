/**
 * VIP client ↔ backend protocol: CONTRACTS.md §2 LiveKit room protocol
 * and §4 HTTP API (current versions and status: see coordination/CONTRACTS.md §2 / §4).
 *
 * The frontend (apps/web, T-CM5) only knows these types. It never sees a
 * case file: case data reaches it as CaseSummary (picker) and, behind the
 * tutor toggle, as debug events on the `vip.state` topic.
 *
 * Voice mode:  web ──HTTP──▶ server (token + dispatch) ; web ◀─WebRTC─▶ LiveKit ◀─▶ agent worker
 * Text mode:   web ──HTTP + SSE──▶ server (engine in-process; works without LiveKit)
 *
 * Forward compatibility (since §2 0.3.1 / §4 0.2.1): every receiver parses messages leniently —
 * a message with an unknown `type` is ignored and logged, never an error — so new union members
 * (e.g. the reserved `vip.control {type:"exam"}`) can be added without breaking older clients.
 *
 * Debug is NOT a security boundary: `debug` is requested by the client, and anything the server
 * sends reaches the browser. The server env `ALLOW_DEBUG` (default false) only switches tutor data
 * off for a session; real tutor access would need authentication (out of scope).
 */

import type { BodyRegion, PersonaId, Setting, Sex } from "./case.js";
import type {
  AffectState,
  CommitResult,
  EmotionLabel,
  SessionSnapshot,
  StudentAct,
  TurnPlan,
} from "./runtime.js";
import type { QuestionTopic } from "./case.js";
import type { FactBody, FactCategory, FactId, IceId, MvpFact, Reveal, Trigger } from "./case.js"; // §2 0.3.7 CaseDebug (#67)
import type { ObjectiveEvidence, ObjectiveKind } from "./case.js"; // §2 0.4.3 CaseDebug.objectives (#140)
import type { TurnFlagInfo } from "./runtime.js"; // §2 0.3.6 TurnDebug guards (#49); own line to keep merges mechanical
import type { DiagnosticMethod, ImagingRegion, LabValue } from "./case.js"; // §2 / §4 diagnostic orders (OD-10, #77)
import type { ScoreCard } from "./scorecard.js"; // §2 0.3.11 ScoreCardResponse (#119)
import type { PersonaLook } from "./appearance.js"; // §2 0.4.7 / §4 0.2.13 appearance (#220)

// ─────────────────────────────────────────────────────────────────────────────
// HTTP API (apps/server, T-CM5) — base path /api, JSON
// ─────────────────────────────────────────────────────────────────────────────

/** Persona entry for the picker (no hidden data). */
export interface PersonaSummary {
  personaId: PersonaId;
  name: string;
  age: number;
  sex: Sex;
  /**
   * behaviour.style ("anxious", "stoic_minimiser" …). **Tutor-only:** the web app shows it only in
   * tutor mode (debug toggle on), never on the student's picker, since it primes the student.
   */
  style: string;
  /** Since §4 0.2.13 (#220): the patient's look (quality, parametric face, portrait); never provider ids. */
  appearance?: PersonaLook;
}

/** GET /api/cases → CaseSummary[] */
export interface CaseSummary {
  caseId: string;
  setting: Setting;
  doorNote: string;
  review: "unreviewed" | "reviewed";
  personas: PersonaSummary[];
}

export type SessionMode = "voice" | "text";

/**
 * Voice pipeline (since §2 0.3.2 / §4 0.2.2, D-CM14). `cascade` = B: STT → engine (Director + Speaker) → TTS.
 * `realtime` = A: OpenAI Realtime speech-to-speech; the engine still decides what may be said (Director),
 * the realtime model speaks it. Default: env VOICE_PIPELINE, else "cascade".
 */
export type VoicePipeline = "cascade" | "realtime";
export const DEFAULT_VOICE_PIPELINE: VoicePipeline = "cascade";

/** GET /api/health (typed since §4 0.2.1). */
export interface HealthResponse {
  ok: true;
  engine: "fake" | "real";
  /** LiveKit env present (voice mode possible). */
  voice: boolean;
  /** Server env ALLOW_DEBUG; the web app hides the debug toggle when false (since 0.2.1). */
  debugAllowed?: boolean;
  /**
   * Server env `CASE_FACTORY=1` (D-MN5, since §4 0.2.5): the tutor-only Case lab routes exist. Absent when off, and the
   * web app shows the Case lab only when this is true and tutor view is allowed.
   */
  caseFactory?: boolean;
}

// ── Case lab (since §4 0.2.5, #142, D-MN5): `/api/case-factory/*`, present only with server env CASE_FACTORY=1 ──

/** One disease module of the registry (GET /api/case-factory/diseases). */
export interface CaseFactoryDisease {
  /** Registry slug, e.g. `angina-stable`. */
  id: string;
  /** Display name, e.g. "stable angina pectoris (chronic coronary syndrome)". */
  label: string;
}
export interface CaseFactoryDiseasesResponse {
  diseases: CaseFactoryDisease[];
}

/** One dataset row, demographics only (no free-text biography). */
export interface CaseFactoryPersonaRow {
  index: number;
  age: number;
  sex: Sex;
  occupation: string;
  /** District and federal state. */
  place: string;
  household: string;
}
export interface CaseFactoryPersonasResponse {
  rows: CaseFactoryPersonaRow[];
}

/** One combination the replay cache can generate (since §4 0.2.7; derived from the committed `gen-<disease>-r<row>-s<seed>` cases). */
export interface CaseFactoryCachedCombo {
  /** Registry slug, e.g. `angina-stable`. */
  disease: string;
  row: number;
  seed: number;
  caseId: string;
}
/** GET /api/case-factory/cached → 200. */
export interface CaseFactoryCachedResponse {
  combos: CaseFactoryCachedCombo[];
  /** Since §4 0.2.30 (#208): true when the server allows paid `mode: "live"` generation (CASE_FACTORY_LIVE=1); absent = off. */
  live?: boolean;
}

/** Body of POST /api/case-factory/explain. */
export interface CaseFactoryExplainRequest {
  disease: string;
  /** Dataset row index; null or absent = the row the seed picks ("seeded random"). */
  row?: number | null;
  seed: number;
}

/** One constraint result: pass, warn or reject with its reason. */
export interface CaseFactoryConstraint {
  id: string;
  status: "pass" | "warn" | "reject";
  /** The explain line, e.g. "row 0: 58-year-old man, ... (hard) → ok". */
  message: string;
  suggestion?: string;
}

/** POST /api/case-factory/explain → 200. Free; checks after the persona enrichment only when that is cached. */
export interface CaseFactoryExplainResponse {
  /** The dataset row used (resolved when the request asked for a seeded random row). */
  row: number;
  accepted: boolean;
  /** True when the post-enrichment checks ran (the enrichment was cached). */
  enriched: boolean;
  constraints: CaseFactoryConstraint[];
  /** The CLI's plain-text rendering. */
  text: string;
}

/** Body of POST /api/case-factory/generate. */
export interface CaseFactoryGenerateRequest extends CaseFactoryExplainRequest {
  /** `replay` = committed cache, free. `live` = paid; 403 `live_disabled` unless server env CASE_FACTORY_LIVE=1. */
  mode: "replay" | "live";
  /** Since §4 0.2.32 (#219): pin the personality before binding (absent = drawn; the case id then carries a pin suffix). */
  personality?: CaseFactoryPersonalityPin;
}

/** One auditor finding of an audit round. */
export interface CaseFactoryFinding {
  id: string;
  path?: string;
  area: string;
  /** What the auditor said. */
  originalSeverity: string;
  /** After the evidence check; differs from `originalSeverity` when code demoted it (see `demoted`). */
  severity: string;
  message: string;
  evidence?: { ref: string; quote: string };
  /** Reason code lowered the severity. */
  demoted?: string;
}

/** One audit round: findings, and the auditor's fixed / not fixed verdict on the previous round's findings. */
export interface CaseFactoryAuditRound {
  round: number;
  model: string;
  findings: CaseFactoryFinding[];
  previous: { id: string; status: string; note: string }[];
}

/** Compact summary of a generated case for the result card. */
export interface CaseFactoryCaseCard {
  personaName: string;
  age: number;
  sex: Sex;
  occupation?: string;
  opener: string;
  /** Idea / concern / expectation texts. */
  ice: { type: "idea" | "concern" | "expectation"; text: string }[];
  /** The scripted untruth, if the case has one (what the patient claims instead). */
  lie?: { stated: string; caughtWhen: string[] };
  /** Always `unreviewed` for factory output. */
  review: "unreviewed" | "reviewed";
}

/** POST /api/case-factory/generate → 200. */
export interface CaseFactoryGenerateResponse {
  caseId: string;
  row: number;
  mode: "replay" | "live";
  explain: CaseFactoryExplainResponse;
  auditRounds: CaseFactoryAuditRound[];
  /** Validator and lint warnings of the writer plus the lock's non-error findings. */
  warnings: string[];
  card: CaseFactoryCaseCard;
}

/**
 * One disease option for an authored person (since §4 0.2.31, #208, D-CM93): the same person with another disease.
 * `eligible` comes from the module's own constraint check run on the authored persona (free, no LLM).
 */
export interface CaseFactoryPersonOption {
  /** Registry slug. */
  disease: string;
  label: string;
  /** The module's hard constraints accept the person. */
  eligible: boolean;
  /** Reason lines of the failed hard constraints, e.g. "Frank Miller is 58; this case needs 60+" (empty when eligible). */
  reasons: string[];
  /** A case for this person and disease is already generated, so replay is free. */
  cached: boolean;
  /** Its case id when cached. */
  caseId?: string;
}
/** GET /api/case-factory/person-options?caseId=&personaId= → 200. */
export interface CaseFactoryPersonOptionsResponse {
  caseId: string;
  personaId: PersonaId;
  options: CaseFactoryPersonOption[];
}
/** Body of POST /api/case-factory/generate-for-person: keeps the authored person, changes only the disease. */
export interface CaseFactoryGenerateForPersonRequest {
  /** Case the person was authored in. */
  baseCaseId: string;
  personaId: PersonaId;
  disease: string;
  mode: "replay" | "live";
  /** Default 7. */
  seed?: number;
}
/** POST /api/case-factory/generate-for-person → 200 (same shape as generate; `row` is a stand-in key, not a dataset row). */
export type CaseFactoryGenerateForPersonResponse = CaseFactoryGenerateResponse;

/** Body of POST /api/case-factory/play. */
export interface CaseFactoryPlayRequest {
  caseId: string;
}

/** POST /api/case-factory/play → 200: the case can now be started through POST /api/sessions (mode text). */
export interface CaseFactoryPlayResponse {
  caseId: string;
  personaIds: PersonaId[];
  /** Same shape as one GET /api/cases entry, so the web can start the session without listing the case in the picker. */
  summary: CaseSummary;
  /** Since §4 0.2.33 (#219): each persona's real OCEAN and behaviour, so "Adjust character" on a generated case starts from them. */
  personalities?: Partial<Record<PersonaId, CaseFactoryPersonalityView>>;
}

// ── Personality designer (since §4 0.2.12, #203): GET /api/case-factory/variant-bases, POST /api/case-factory/variant ──

/** Preset names of the designer (same as `Personality.preset`). */
export type CaseFactoryPresetName = "neutral" | "overanxious" | "distrustful" | "stoic_minimiser" | "chatty" | "impatient" | "withdrawn";

/** Behaviour part of a persona's personality as the designer shows and edits it. */
export interface CaseFactoryBehaviour {
  style: "neutral" | "anxious" | "distrustful" | "impatient" | "stoic_minimiser" | "verbose" | "withdrawn";
  verbosity: "terse" | "average" | "chatty";
  disclosurePolicy: "open" | "guarded" | "minimising" | "concealing";
  /** Trust at the start, 0-1. */
  rapportStart: number;
}

/** Big Five T-scores 20-80 (the server clamps requests to this range). */
export interface CaseFactoryOcean {
  O: number;
  C: number;
  E: number;
  A: number;
  N: number;
}

/** A persona's current personality: what the designer starts from, and what a variant ended up with. */
export interface CaseFactoryPersonalityView {
  ocean?: CaseFactoryOcean;
  behaviour: CaseFactoryBehaviour;
  /** Salient trait lines the speaker gets from the OCEAN scores (engine `oceanTraitLines`). */
  salient: string[];
}

/** One base persona offered by the designer. */
export interface CaseFactoryVariantPersona {
  personaId: PersonaId;
  name: string;
  age: number;
  sex: Sex;
  personality: CaseFactoryPersonalityView;
}

/** One base case offered by the designer. */
export interface CaseFactoryVariantBase {
  caseId: string;
  setting: Setting;
  personas: CaseFactoryVariantPersona[];
}

/** One preset chip: label, one-line hint and the behaviour and OCEAN scores it stands for. */
export interface CaseFactoryPresetInfo {
  label: string;
  hint: string;
  behaviour: CaseFactoryBehaviour;
  ocean: CaseFactoryOcean;
}

/** GET /api/case-factory/variant-bases → 200: the authored cases with their personas' current personality, plus the presets. */
export interface CaseFactoryVariantBasesResponse {
  bases: CaseFactoryVariantBase[];
  presets: Record<CaseFactoryPresetName, CaseFactoryPresetInfo>;
  /** Allowed values of the behaviour selects (from the server so the web bundle carries no style names, see leakcheck). */
  options: { style: CaseFactoryBehaviour["style"][]; verbosity: CaseFactoryBehaviour["verbosity"][]; disclosurePolicy: CaseFactoryBehaviour["disclosurePolicy"][] };
}

/** Body of POST /api/case-factory/variant. Preset first, then `ocean`, then `behaviour` override it. */
export interface CaseFactoryVariantRequest {
  /** Authored case or a generated `gen-*` case. */
  caseId: string;
  personaId: PersonaId;
  preset?: CaseFactoryPresetName;
  ocean?: CaseFactoryOcean;
  behaviour?: Partial<CaseFactoryBehaviour>;
}

/** POST /api/case-factory/variant → 200: a `play` response for the new `gen-var-<base>-<hash>` case plus its personality. */
export interface CaseFactoryVariantResponse extends CaseFactoryPlayResponse {
  baseCaseId: string;
  personality: CaseFactoryPersonalityView;
}

// ── Generate patient (since §4 0.2.32, #219, T-CM115): GET /api/case-factory/catalog, POST /api/case-factory/draw ──

/** Personality slot of a recipe: drawn from the seed, or pinned. A pin enters the pipeline before binding (never a post-hoc variant). */
export type CaseFactoryPersonalityPin =
  | { kind: "drawn" }
  /** "Like <named persona>": that persona's OCEAN and behaviour only; the person stays a dataset row. */
  | { kind: "persona"; caseId: string; personaId: PersonaId }
  | { kind: "preset"; preset: CaseFactoryPresetName }
  /** Custom OCEAN scores (clamped to 20-80); the behaviour is derived from them like a drawn one. */
  | { kind: "ocean"; ocean: CaseFactoryOcean };

/** Person slot of a recipe request: a dataset row, a filter the seed draws from, or a whole named person. */
export type CaseFactoryPersonPin =
  | { kind: "row"; row: number }
  | { kind: "filter"; ageMin?: number; ageMax?: number; sex?: Sex }
  /** "Keep <named person>": the existing keep-person path (D-CM93); the personality stays as authored. */
  | { kind: "keep"; caseId: string; personaId: PersonaId };

/** Body of POST /api/case-factory/draw: every slot but the seed is optional (absent = drawn from the seed). */
export interface CaseFactoryRecipeRequest {
  seed: number;
  /** Registry slug. */
  disease?: string;
  person?: CaseFactoryPersonPin;
  personality?: CaseFactoryPersonalityPin;
}

/** A fully resolved recipe: every slot concrete. `code` is a short copyable string that reproduces the draw. */
export interface CaseFactoryRecipe {
  seed: number;
  disease: string;
  person: { kind: "row"; row: number } | { kind: "keep"; caseId: string; personaId: PersonaId };
  personality: CaseFactoryPersonalityPin;
  code: string;
}

/** A named authored person the recipe can reuse (catalog). */
export interface CaseFactoryCatalogPersona {
  caseId: string;
  personaId: PersonaId;
  name: string;
  age: number;
  sex: Sex;
  personality: CaseFactoryPersonalityView;
}

/** A previously generated case (catalog `recent`, newest first). */
export interface CaseFactoryRecentCase {
  caseId: string;
  personaName: string;
  age: number;
  sex: Sex;
  /** Disease label, when the case names one. */
  disease?: string;
  /** Case file mtime, ISO 8601. */
  createdAt: string;
  /** Since §4 0.2.34 (#219): the patient's look (never provider ids); absent from older servers. */
  appearance?: PersonaLook;
}

/** Spend state of this server process (live generation only). */
export interface CaseFactoryBudget {
  capUsd: number;
  spentUsd: number;
  remainingUsd: number;
}

/** GET /api/case-factory/catalog → 200: everything the recipe form offers. */
export interface CaseFactoryCatalogResponse {
  diseases: CaseFactoryDisease[];
  rowCount: number;
  /** Ranges the person filter can use. */
  rowFacets: { ageMin: number; ageMax: number; sexes: Sex[] };
  namedPersonas: CaseFactoryCatalogPersona[];
  presets: CaseFactoryVariantBasesResponse["presets"];
  /** Allowed behaviour values (from the server so the web bundle carries no style names, see leakcheck). */
  options: CaseFactoryVariantBasesResponse["options"];
  /** True when paid `mode: "live"` generation is allowed (CASE_FACTORY_LIVE=1). */
  live: boolean;
  budget: CaseFactoryBudget;
  recent: CaseFactoryRecentCase[];
}

/** Whether a drawn recipe can be turned into a case now: `cached` = free replay, `live` = paid, the rest cannot. */
export type CaseFactoryAvailability = "cached" | "live" | "live_disabled" | "rejected" | "budget_exceeded";

/** The person a draw produced (dataset demographics, or the kept named person). */
export interface CaseFactoryDrawnPerson {
  kind: "row" | "keep";
  /** Only for a kept person (a dataset row's name is drawn during generation). */
  name?: string;
  age: number;
  sex: Sex;
  occupation?: string;
  place?: string;
}

/** A row the draw skipped because the disease rejects it. */
export interface CaseFactoryDrawAttempt {
  row: number;
  age: number;
  sex: Sex;
  /** Why the disease module rejected it. */
  reasons: string[];
}

/** POST /api/case-factory/draw → 200. Free, deterministic, no LLM call. */
export interface CaseFactoryDrawResponse {
  recipe: CaseFactoryRecipe;
  person: CaseFactoryDrawnPerson;
  /** The OCEAN and behaviour the generated case will get (drawn or pinned), shown before any generation. */
  personality: CaseFactoryPersonalityView;
  explain: CaseFactoryExplainResponse;
  /** Rows skipped before this one (empty when the first draw fit). */
  attempts: CaseFactoryDrawAttempt[];
  /** Id the generated case will have. */
  caseId: string;
  availability: CaseFactoryAvailability;
  /** Rough cost of a live generation in USD; present when `availability` is `live` or `budget_exceeded`. */
  estimateUsd?: number;
  /** Since §4 0.2.34 (#219): the look the generated case will get (same selector, never provider ids); `fallback` = no portrait. */
  appearance?: PersonaLook;
}

/** One line of a scripted student (#205): plain student speech plus tutor labels. */
export interface ScriptedStudentLine {
  /** 1-based position. */
  n: number;
  /** What the student says (typed or read aloud). */
  text: string;
  /** Short tutor label, e.g. "free release", "lie probe", "catch the lie", "ICE: concern", "order". */
  purpose: string;
  /** Fact / ICE ids (or `method[:region]` for an order) the line aims at. Tutor only. */
  targets?: string[];
}

/** GET /api/case-factory/script?caseId=&personaId= → 200: a deterministic student script for the case and persona (#205). Tutor only. */
export interface ScriptedStudent {
  caseId: string;
  personaId: PersonaId;
  lines: ScriptedStudentLine[];
}

/** POST /api/sessions */
export interface CreateSessionRequest {
  caseId: string;
  personaId: PersonaId;
  mode: SessionMode;
  /**
   * Tutor mode: send debug data (turn_debug events, snapshots in session_ended / end response).
   * Default false everywhere; the web app sets it only when the tutor toggle is on.
   * The server forces it to false (also in DispatchMetadata) when env ALLOW_DEBUG is false.
   * Not a security boundary (see the file header).
   */
  debug?: boolean;
  /** Voice mode only: which pipeline to run (A/B testing, D-CM14). Unset = server default. Ignored for text. */
  pipeline?: VoicePipeline;
}

/** 201 response of POST /api/sessions */
export type CreateSessionResponse =
  | {
      mode: "voice";
      sessionId: string;
      /** wss:// URL of the LiveKit server. */
      livekitUrl: string;
      /** Short-lived participant token (TTL ≤ 15 min), room join + agent dispatch. */
      token: string;
      roomName: string;
    }
  | { mode: "text"; sessionId: string };

/**
 * POST /api/sessions/:id/turns (text mode only). Response: text/event-stream,
 * one JSON TextTurnEvent per `data:` line. `{ "kind": "open" }` starts the encounter.
 */
export type TextTurnRequest = { kind: "open" } | { kind: "student"; text: string };

/** SSE event of a text turn. Clients ignore (and log) events with an unknown `type`. */
export type TextTurnEvent =
  | { type: "patient_delta"; text: string }
  | { type: "patient_done"; turn: number; text: string; emotion: EmotionLabel }
  | { type: "state"; event: VipStateEvent }
  | { type: "error"; message: string };

/**
 * POST /api/sessions/:id/end (text mode; voice mode ends via vip.control).
 * `snapshot` (fact ids + stages) only when the session was created with debug: true;
 * student mode gets `{}` (since §4 0.2).
 */
export interface EndSessionResponse {
  snapshot?: SessionSnapshot;
}

/**
 * Answer of GET /api/sessions/:id/score: the score card, or `pending` while the session's turn log has no student
 * turn yet (voice: the agent writes its last lines a moment after "End"; poll).
 * Since §2 0.3.11 (#119): GET /api/sessions/:id/score
 */
export type ScoreCardResponse = { card: ScoreCard } | { pending: true };

/**
 * Path prefix under which the server serves image-bank files: `GET /api/diagnostic-images/:id` (#133, D-LM4).
 * `DiagnosticResult.image.url` is this prefix + the opaque bank id, relative to the API origin; a client accepts no
 * other image URL. Since §2 0.4.1 / §4 0.2.8.
 */
export const DIAGNOSTIC_IMAGE_PATH = "/api/diagnostic-images/";

/**
 * One diagnostic result as the student sees it (OD-10 / D-CM45, D-CM50, #77; since §2 0.3.10 / §4 0.2.3).
 * A deterministic lookup in the case file (`lookupDiagnostic` in @vip/engine); student-safe by construction and the
 * same in student and tutor mode. It is only ever sent as the answer to an order.
 */
export interface DiagnosticResult {
  method: DiagnosticMethod;
  /**
   * X-ray / MRI only: the region that was ordered, or the region of the case entry that answered an order without
   * one. Never set for labs / ecg. Since §2 0.3.13 / §4 0.2.6 (#132).
   */
  region?: ImagingRegion;
  /** False = the case defines no result for this method; the web shows its own "not available in this case" text. */
  available: boolean;
  /** Labs only: display label of the panel (case `diagnostics.labsPanel`). */
  title?: string;
  /**
   * Labs only: the rows, `name`, `value`, `unit`, `ref` copied field by field. Never a marker for abnormal values:
   * reading the value against `ref` is the student's job.
   */
  labs?: LabValue[];
  /** X-ray / MRI / ECG: the written report. ECG: `findings` = the case's `ecg.report`, no `impression`. */
  report?: { findings: string; impression?: string };
  /**
   * X-ray / MRI only, optional: the image that belongs to the report (image bank, #133, D-LM4). `url` is
   * `DIAGNOSTIC_IMAGE_PATH` + an opaque id (relative, same origin as the API); `attribution` is author + licence
   * only, never a file title (a title can name the diagnosis). Absent = report only. Whether the image comes from
   * the case entry or from the bank's normal study cannot be told from the result. Since §2 0.4.1 / §4 0.2.8.
   */
  image?: { url: string; attribution: string };
}

/** POST /api/sessions/:id/order (text mode; voice mode orders via vip.control). Since §4 0.2.3. */
export interface OrderRequest {
  method: DiagnosticMethod;
  /** X-ray / MRI: the region to image; ignored for labs / ecg. An unknown value is 400 `invalid_body`. Since §4 0.2.6 (#132). */
  region?: ImagingRegion;
}

/** 200 response of POST /api/sessions/:id/order. Since §4 0.2.3. */
export interface OrderResponse {
  result: DiagnosticResult;
}

/** POST /api/sessions/:id/debug (text mode; voice mode toggles via `vip.control {type:"set_debug"}`). Since §4 0.2.4. */
export interface SetDebugRequest {
  debug: boolean;
}

/**
 * 200 response of POST /api/sessions/:id/debug. Since §4 0.2.4. `debug` is the effective flag (always false when the
 * server's ALLOW_DEBUG is off). `caseDebug` is set whenever this call switched tutor data on (once per on-switch; the
 * text turn stream may be closed, so it cannot carry it). Never set in student mode.
 */
export interface SetDebugResponse {
  debug: boolean;
  caseDebug?: CaseDebug;
}

/** Error body for every non-2xx response. */
export interface ApiError {
  error: string;
  details?: unknown;
}

// ─────────────────────────────────────────────────────────────────────────────
// LiveKit room protocol (apps/agent T-CM4 ↔ apps/web T-CM5)
// ─────────────────────────────────────────────────────────────────────────────

/** agentName the worker registers with and the server dispatches. */
export const AGENT_NAME = "vip-patient";

/** JSON in the agent dispatch metadata (token roomConfig.agents[0].metadata). */
export interface DispatchMetadata {
  sessionId: string;
  caseId: string;
  personaId: PersonaId;
  debug: boolean;
  /** Since §2 0.3.2 (D-CM14). Unset = the agent's default (env VOICE_PIPELINE, else "cascade"). */
  pipeline?: VoicePipeline;
}

/** Text-stream topics. lk.* are built into LiveKit Agents; vip.* are ours. */
export const TOPICS = {
  /**
   * Built-in: live transcripts of student and patient (patient = clean text, no markup). §2 0.4.4 (#93): while the Anam
   * avatar is active, chunks are JSON lines and a patient reply starts with an `[label]` emotion cue word; receivers
   * decode and strip it (web `createTranscriptDecoder` / `stripCueTags`).
   */
  transcription: "lk.transcription",
  /** Built-in: typed student input in voice mode (web → agent). */
  chat: "lk.chat",
  /** Ours: agent → web, JSON VipStateEvent, one message per event. */
  state: "vip.state",
  /** Ours: web → agent, JSON VipControlMessage. */
  control: "vip.control",
} as const;

/** Debug view of a plan: what the tutor panel shows. */
export interface TurnDebug {
  turn: number;
  topics: QuestionTopic[];
  acts: StudentAct[];
  released: TurnPlan["releases"];
  iceReleased: TurnPlan["iceReleases"];
  deflections: TurnPlan["deflections"];
  /**
   * Since §2 0.3.6 (D-CM33, #49): the TurnFlagger's story-layer bypass flags of this turn (`kind` + the flagged
   * span of the utterance). Absent when the turn was not flagged. Tutor/debug only, like the whole `turn_debug`.
   */
  flags?: TurnFlagInfo[];
  /**
   * Since §2 0.3.6 (D-CM33, #49): brain-proposed releases the hard case rules blocked this turn, from the turn's
   * `release_blocked:<id>:<rule>` events (`factId` = fact or ICE id, `"?"` for a malformed id; `rule` e.g.
   * `rapport_gate`, `caught_when`, `illegal_step`, `no_trigger`, `cap`, `unknown_id`). Only `DIRECTOR=llm` emits
   * them; absent when nothing was blocked. Tutor/debug only.
   */
  blocked?: TurnBlockedRelease[];
  /**
   * Since §2 0.3.9 (#49): who produced this turn's plan, as in `TurnLogLine.director.source` (`llm` = guarded brain
   * decision, `rules` = rule Director by choice, `fallback` = brain timeout / invalid / missing, event
   * `brain_fallback`). Tutor/debug only.
   */
  source?: "llm" | "rules" | "fallback";
  /**
   * Since §2 0.3.9 (#49): the turn's merged log events (reply, commit and transport events, same list as
   * `TurnLogLine.events`), e.g. `rule_floor:<id>`, `brain_fallback`, `brain_error:<code>`, `stage_coerced:…`,
   * `canary_leak`, `leak_suspect:<id>`. May name fact ids: tutor/debug only, like the whole `turn_debug`.
   */
  events?: string[];
}

/** Since §2 0.3.6 (#49): one release the brain guard blocked (`TurnDebug.blocked`). */
export interface TurnBlockedRelease {
  factId: string;
  rule: string;
}

/**
 * Names of the per-turn timestamps ("marks"), each in ms since t0 (since §2 0.3.3). Hop durations are
 * differences of marks; see docs/build/README.md §9 "Latency tracking" (hop table).
 * Who sets which mark: agent = LiveKit events (`eou`, `transcriptFinal`, `ttsFirstAudio`, `firstAudio`);
 * engine via `ReplyResult.timings` (`brainStart`, `brainEnd`, `guardEnd`, `actorRequest`, `actorFirstToken`);
 * Encounter = wrapped text stream (`firstSentenceReady`, `ttsRequest` when the transport reports it, `replyEnd`).
 * A mark a pipeline cannot observe is simply absent (pipeline A has no `ttsRequest`; text mode has no audio marks).
 */
export type LatencyMarkName =
  /** End-of-utterance decided (turn detector / VAD endpointing finished). Voice only. LiveKit `metrics_collected` EOU `endOfUtteranceDelay` after t0. */
  | "eou"
  /** Final STT transcript available. Voice cascade: `user_input_transcribed` (isFinal); pipeline A: input transcription done. */
  | "transcriptFinal"
  /** `engine.respond` called (Encounter `turn()` entry). Text mode: ~0. */
  | "brainStart"
  /** Brain (LlmDirector) result received, or rule Director finished (fallback/rules). */
  | "brainEnd"
  /** Guard + plan + affect finished, SpeakerContext built (engine). */
  | "guardEnd"
  /** Actor (Speaker LLM / Realtime request) request sent. */
  | "actorRequest"
  /** First actor token (first text delta). */
  | "actorFirstToken"
  /** First complete sentence (≤ ~8 words, README §9) handed to TTS. */
  | "firstSentenceReady"
  /** TTS request sent for the first sentence (cascade, agent `ttsNode`). */
  | "ttsRequest"
  /** First TTS audio frame received (LiveKit TTS metrics `ttfb`, relative to `ttsRequest`). */
  | "ttsFirstAudio"
  /** First patient audio audible (voice: `agent_state_changed` → speaking; text: first delta). The H-10 number. */
  | "firstAudio"
  /** Speaker stream ended (all text generated). */
  | "replyEnd"
  /** Since §2 0.4.8 (#218): speculative speaker request sent (rule plan, while the brain decides). Engine. */
  | "specRequest"
  /** Since §2 0.4.8 (#218): first token of the speculative call (held inside the engine until the verdict). Engine. */
  | "specFirstToken"
  /** Since §2 0.4.8 (#218): first complete sentence of the speculative call (held until the verdict). Engine. */
  | "specFirstSentence";

/**
 * Latency of one turn in ms; t0 = end of student speech (voice: `user_state_changed` speaking → listening) or
 * request arrival (text / CLI). Since §2 0.3.3 every hop below is optional except the two historical engine
 * fields; one `TurnLatency` per turn is assembled by the Encounter (T-CM6) and written into `TurnLogLine.latency`.
 * Derived hop fields are computed by the Encounter from `marks` (and `ReplyResult.timings`); the report tool
 * (`npm run latency`) reads the hop fields and falls back to `marks` for lines that only carry marks.
 */
export interface TurnLatency {
  /** End of speech → final transcript (= `marks.transcriptFinal`). */
  sttMs?: number;
  /** Endpointing: t0 → end-of-utterance decided (= `marks.eou`); LiveKit EOU delay. Voice only. Since 0.3.3. */
  endpointingMs?: number;
  analyzeMs: number;
  planMs: number;
  /** Brain call (LlmDirector or rule Director) wall time = `ReplyResult.timings.brainMs`. Since 0.3.3. */
  brainMs?: number;
  /** Guard over the BrainDecision + plan build = `ReplyResult.timings.guardMs`. Since 0.3.3. */
  guardMs?: number;
  /** Speaker request → first token. */
  llmFirstTokenMs?: number;
  /** Same as `llmFirstTokenMs` under the hop naming (actor = Speaker or Realtime model); Encounter fills both. Since 0.3.3. */
  actorFirstTokenMs?: number;
  /** Actor request → first complete sentence ready for TTS. Since 0.3.3. */
  firstSentenceMs?: number;
  /** First text to TTS → first audio frame. */
  ttsFirstAudioMs?: number;
  /** Time from the end of speech to the Encounter `turn()` call (transport + queueing), if measurable. Since 0.3.3. */
  handoffMs?: number;
  /** t0 → first patient audio frame (voice) or first text delta (text). The H-10 number. */
  firstAudioMs?: number;
  /** t0 → reply fully generated (`replyEnd`); text mode total. Since 0.3.3. */
  totalMs?: number;
  /** Raw timestamps in ms since t0, see `LatencyMarkName`. Source of truth for the derived hop fields. Since 0.3.3. */
  marks?: Partial<Record<LatencyMarkName, number>>;
}

/**
 * One region of the student's body figure (since §2 0.3.5, D-LM3): the `felt` wordings (case `MvpFact.body.felt`)
 * of every fact in this region the student has heard in full, in case-file order. No fact id, stage or truth.
 */
export interface BodyPoint {
  region: BodyRegion;
  felt: string[];
}

/** Since §2 0.3.7 (#67): one fact as the tutor sees it; the live stage is in `TurnDebug.snapshot.facts[id].stage`. */
export interface CaseDebugFact {
  id: FactId;
  category: FactCategory;
  relevance: MvpFact["relevance"];
  /** Persona-effective (`factOverrides` applied), like `triggers`. */
  reveal?: Reveal;
  triggers?: Trigger[];
  lay: string;
  vague?: string;
  /** Clinical truth, tutor-only. */
  truth: string;
  untruth?: { kind: "lie" | "honest_error" | "contradiction"; stated: string; resolveTriggers: Trigger[] };
  body?: FactBody;
}

/** Since §2 0.3.7 (#67): one ICE item of the persona. */
export interface CaseDebugIce {
  id: IceId;
  type: "idea" | "concern" | "expectation";
  text: string;
  reveal: Reveal;
  unlock?: Trigger[];
}

/** Since §2 0.3.7 (#67): the persona card. */
export interface CaseDebugPersona {
  personaId: PersonaId;
  name: string;
  age: number;
  sex: Sex;
  biography: string;
  style: string;
  verbosity: string;
  disclosurePolicy: string;
  rapportStart: number;
  opener: string;
  mood: string;
}

/** Since §2 0.4.3 (#140): one learning objective with its linked ids, as the tutor sees it. */
export interface CaseDebugObjective {
  id: string;
  text: string;
  kind: ObjectiveKind;
  /** Linked fact / ICE ids, pertinent negatives and communication criteria (empty for plain strings). */
  evidence: ObjectiveEvidence;
}

/** Since §2 0.3.7 (#67); tutor-only, sent once per session when debug is effective. */
export interface CaseDebug {
  caseId: string;
  doorNote: string;
  chiefComplaint: string;
  persona: CaseDebugPersona;
  facts: CaseDebugFact[];
  ice: CaseDebugIce[];
  pertinentNegatives: string[];
  /** Since §2 0.4.3 (#140): the case's learning objectives (plain strings normalised to `obj-<n>`); absent when none. */
  objectives?: CaseDebugObjective[];
}

/**
 * agent/server → web on `vip.state` (voice) or inside TextTurnEvent (text).
 * Emitted by the Encounter (encounter.ts); the web ignores (and logs) unknown `type`s.
 */
export type VipStateEvent =
  | {
      type: "session_started";
      sessionId: string;
      caseId: string;
      personaId: PersonaId;
      personaName: string;
      doorNote: string;
      /** Since §2 0.4.7 (#220): the patient's look; absent from older senders. */
      appearance?: PersonaLook;
    }
  /**
   * Emotion of the reply that is starting. The input for every embodiment (Stage 1: SVG face;
   * later: a live avatar). Always sent (no hidden data). `at` = sender clock (epoch ms) when the
   * reply started, so an embodiment can align expression and audio (optional, since §2 0.3).
   */
  | { type: "patient_emotion"; turn: number; emotion: EmotionLabel; intensity: number; at?: number }
  /**
   * Where the patient has said it hurts, for the student's body figure (since §2 0.3.5, D-LM3 / D-CM31). Student-safe
   * by construction, so sent in student and tutor mode alike: only the `felt` wordings of facts whose stage after the
   * commit is `full` or `corrected` (never hidden, vague or untruth); no fact ids, stages or truth. Always the full
   * current list (idempotent, one `BodyPoint` per region, regions in the case-file order of their first shown fact),
   * sent after a committed turn when it changed; never sent while it is empty and was never non-empty. `turn` = the
   * committed turn. A fact can count as revealed without proof it was spoken (`missing_ref`, `unconfirmed_release`,
   * CONTRACTS §2 0.3.5), so a `felt` may show that the student did not hear; hidden facts never appear.
   */
  | { type: "patient_body"; turn: number; points: BodyPoint[] }
  /**
   * Since §2 0.3.7 (#67, T-CM38): the static case file for the tutor view. Sent once right after `session_started`
   * and again when `set_debug` turns debug on mid-session if it was not sent yet; same gate as `turn_debug`
   * (`debug && allowDebug`), never in student mode. Live stages come from `turn_debug.snapshot`.
   */
  | { type: "case_debug"; case: CaseDebug }
  /**
   * Since §2 0.3.10 (OD-10, #77): the answer to an order (`vip.control {type:"order"}`; the text path gets the same
   * `DiagnosticResult` as the HTTP response instead). Sent in student and tutor mode alike (no debug gate); not tied
   * to a turn. An order never changes the patient's knowledge or replies.
   */
  | { type: "diagnostic_result"; result: DiagnosticResult }
  /** After each committed turn; only when DispatchMetadata.debug. */
  | {
      type: "turn_debug";
      debug: TurnDebug;
      commit: CommitResult;
      rapport: number;
      affect: AffectState;
      latency: TurnLatency;
      snapshot: SessionSnapshot;
    }
  /**
   * End trigger fired or the user ended the session. `snapshot` only when debug is on
   * (since §2 0.3; never send fact ids/stages in student mode).
   */
  | { type: "session_ended"; reason: "end_trigger" | "user" | "timeout" | "error"; snapshot?: SessionSnapshot }
  | { type: "error"; message: string; recoverable: boolean };

/**
 * Reserved room participant roles (§2 0.3). The agent is the patient's voice; an optional
 * avatar worker (LiveKit `AvatarSession`, stage 2+) joins as its own participant, takes the
 * agent's audio and publishes video + lip-synced audio. It marks itself with the attribute
 * `lk.publish_on_behalf` = the agent's identity (LiveKit convention, `@livekit/agents`
 * constants). The web app shows that participant's video if present, else the SVG face.
 */
export const PARTICIPANT_ROLES = {
  /** Attribute set by an avatar worker; value = identity of the agent it speaks for. */
  avatarAttribute: "lk.publish_on_behalf",
} as const;

/**
 * web → agent on `vip.control`. The agent ignores (and logs) unknown `type`s.
 * `set_debug` is ignored when the agent's env ALLOW_DEBUG is false.
 * Reserved, not yet a member (K10 exam/results, later): `{ type: "exam"; examId: string }`
 * (voice-mode exam request; the agent asks the engine host, the result comes back on `vip.state`).
 */
export type VipControlMessage =
  | { type: "end_session" }
  | { type: "set_debug"; debug: boolean }
  /**
   * Since §2 0.3.10 (OD-10, #77): order one diagnostic result in voice mode; the agent answers with
   * `vip.state {type:"diagnostic_result"}`. Dropped (and logged) after the session ended or for an unknown `method`.
   * Since §2 0.3.13 (#132): optional `region` for xray / mri; an unknown region is dropped (and logged) while the
   * order itself still goes through.
   */
  | { type: "order"; method: DiagnosticMethod; region?: ImagingRegion };
