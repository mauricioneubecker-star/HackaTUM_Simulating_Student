/**
 * VIP client ↔ backend protocol (DRAFT): CONTRACTS.md §2 LiveKit room protocol v0.2
 * and §4 HTTP API v0.1.
 *
 * The frontend (apps/web, T-CM5) only knows these types. It never sees a
 * case file: case data reaches it as CaseSummary (picker) and, behind the
 * tutor toggle, as debug events on the `vip.state` topic.
 *
 * Voice mode:  web ──HTTP──▶ server (token + dispatch) ; web ◀─WebRTC─▶ LiveKit ◀─▶ agent worker
 * Text mode:   web ──HTTP + SSE──▶ server (engine in-process; works without LiveKit)
 */

import type { PersonaId, Setting, Sex } from "./case.js";
import type {
  AffectState,
  CommitResult,
  EmotionLabel,
  SessionSnapshot,
  StudentAct,
  TurnPlan,
} from "./runtime.js";
import type { QuestionTopic } from "./case.js";

// ─────────────────────────────────────────────────────────────────────────────
// HTTP API (apps/server, T-CM4) — base path /api, JSON
// ─────────────────────────────────────────────────────────────────────────────

/** Persona entry for the picker (no hidden data). */
export interface PersonaSummary {
  personaId: PersonaId;
  name: string;
  age: number;
  sex: Sex;
  /** behaviour.style, shown as "anxious", "stoic minimiser" … (tutor-facing). */
  style: string;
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

/** POST /api/sessions */
export interface CreateSessionRequest {
  caseId: string;
  personaId: PersonaId;
  mode: SessionMode;
  /** Send debug events (vip.state turn payloads with plans). Default true in dev. */
  debug?: boolean;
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

export type TextTurnEvent =
  | { type: "patient_delta"; text: string }
  | { type: "patient_done"; turn: number; text: string; emotion: EmotionLabel }
  | { type: "state"; event: VipStateEvent }
  | { type: "error"; message: string };

/** POST /api/sessions/:id/end → { snapshot } (text mode; voice mode ends via vip.control). */
export interface EndSessionResponse {
  snapshot: SessionSnapshot;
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
}

/** Text-stream topics. lk.* are built into LiveKit Agents; vip.* are ours. */
export const TOPICS = {
  /** Built-in: live transcripts of student and patient (patient = clean text, no markup). */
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
}

/** Latency of one turn in ms; t0 = end of student speech (VAD end / text submit). */
export interface TurnLatency {
  /** End of speech → final transcript. */
  sttMs?: number;
  analyzeMs: number;
  planMs: number;
  /** Speaker request → first token. */
  llmFirstTokenMs?: number;
  /** First text to TTS → first audio frame. */
  ttsFirstAudioMs?: number;
  /** t0 → first patient audio frame (voice) or first text delta (text). The H-10 number. */
  firstAudioMs?: number;
}

/** agent/server → web on `vip.state` (voice) or inside TextTurnEvent (text). */
export type VipStateEvent =
  | {
      type: "session_started";
      sessionId: string;
      caseId: string;
      personaId: PersonaId;
      personaName: string;
      doorNote: string;
    }
  /** Emotion of the reply that is starting; drives the 2D face. Always sent (no hidden data). */
  | { type: "patient_emotion"; turn: number; emotion: EmotionLabel; intensity: number }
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
  /** End trigger fired or tutor ended the session. */
  | { type: "session_ended"; reason: "end_trigger" | "user" | "timeout" | "error"; snapshot: SessionSnapshot }
  | { type: "error"; message: string; recoverable: boolean };

/** web → agent on `vip.control`. */
export type VipControlMessage = { type: "end_session" } | { type: "set_debug"; debug: boolean };
