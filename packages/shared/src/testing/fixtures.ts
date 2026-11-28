/**
 * Golden protocol fixtures (typed, so they break at compile time when protocol.ts changes).
 * Lets the web app (T-CM5) build reducers, SSE parsing and the face against realistic event
 * sequences without a running server or agent. Wording matches the fake engine on the
 * angina-stable-001 case (P-downplayer). Browser-safe: no node:* imports.
 */
import type { AffectState, SessionSnapshot } from "../runtime.js";
import type { CaseSummary, TextTurnEvent, VipStateEvent } from "../protocol.js";

const AFFECT: AffectState = {
  anxiety: 0.35,
  irritation: 0.2,
  sadness: 0.1,
  pain: 0.2,
  embarrassment: 0,
  label: "anxious",
  intensity: 0.35,
};

/** Snapshot after turn 1 of the golden text conversation (debug only). */
export const FIXTURE_SNAPSHOT: SessionSnapshot = {
  sessionId: "fixture-session",
  caseId: "angina-stable-001",
  personaId: "P-downplayer",
  turn: 1,
  rapport: 0.37,
  affect: AFFECT,
  ended: false,
  facts: {
    "F-headache": { stage: "full", spokenAtTurn: 0 },
    "F-smoking": { stage: "vague", spokenAtTurn: 1 },
    "F-pain": { stage: "hidden" },
  },
  ice: {},
};

/** GET /api/cases response (subset: one case). */
export const FIXTURE_CASES: CaseSummary[] = [
  {
    caseId: "angina-stable-001",
    setting: "GP",
    doorNote: "Patient with chest discomfort. Take a focused history. 8 minutes.",
    review: "unreviewed",
    personas: [
      { personaId: "P-downplayer", name: "Frank Miller", age: 58, sex: "male", style: "stoic_minimiser" },
      { personaId: "P-worrier", name: "Linda Hoffmann", age: 61, sex: "female", style: "anxious" },
    ],
  },
];

/** SSE events of the text-mode open turn (`{kind:"open"}`), student mode (debug false). */
export const FIXTURE_TEXT_OPEN_TURN: TextTurnEvent[] = [
  {
    type: "state",
    event: {
      type: "session_started",
      sessionId: "fixture-session",
      caseId: "angina-stable-001",
      personaId: "P-downplayer",
      personaName: "Frank Miller",
      doorNote: "Patient with chest discomfort. Take a focused history. 8 minutes.",
    },
  },
  { type: "state", event: { type: "patient_emotion", turn: 0, emotion: "calm", intensity: 0.2, at: 1764300000000 } },
  { type: "patient_delta", text: "Morning. " },
  { type: "patient_delta", text: "Honestly, it's probably nothing. " },
  { type: "patient_delta", text: "My wife made me come." },
  {
    type: "patient_done",
    turn: 0,
    text: "Morning. Honestly, it's probably nothing. My wife made me come.",
    emotion: "calm",
  },
];

/** SSE events of one student text turn ("Do you smoke?"), tutor mode (debug true → turn_debug). */
export const FIXTURE_TEXT_STUDENT_TURN: TextTurnEvent[] = [
  { type: "state", event: { type: "patient_emotion", turn: 1, emotion: "anxious", intensity: 0.35, at: 1764300012000 } },
  { type: "patient_delta", text: "Now " },
  { type: "patient_delta", text: "and then." },
  { type: "patient_done", turn: 1, text: "Now and then.", emotion: "anxious" },
  {
    type: "state",
    event: {
      type: "turn_debug",
      debug: {
        turn: 1,
        topics: ["smoking"],
        acts: ["closed_question"],
        released: [{ id: "F-smoking", toStage: "vague", say: "Now and then.", because: "addressed:smoking" }],
        iceReleased: [],
        deflections: [],
      },
      commit: { revealed: [{ id: "F-smoking", stage: "vague" }], iceRevealed: [], unheard: [] },
      rapport: 0.37,
      affect: AFFECT,
      latency: { analyzeMs: 2, planMs: 1, llmFirstTokenMs: 380, firstAudioMs: 420 },
      snapshot: FIXTURE_SNAPSHOT,
    },
  },
];

/**
 * A `patient_body` event (CONTRACTS §2 0.3.5) after turn 2, once chest pain and its spread into the arm were heard in
 * full: the `felt` wordings of the angina case's F-pain and F-radiation. Student-safe: no ids, stages or truth.
 */
export const FIXTURE_PATIENT_BODY: Extract<VipStateEvent, { type: "patient_body" }> = {
  type: "patient_body",
  turn: 2,
  points: [
    { region: "chest", felt: ["Like a tight band round my chest when I take the stairs"] },
    { region: "left_arm", felt: ["Sometimes it goes down into my left arm"] },
  ],
};

/** `vip.state` messages of one voice turn (tutor mode), then the session end in student mode. */
export const FIXTURE_VOICE_TURN: VipStateEvent[] = [
  { type: "patient_emotion", turn: 1, emotion: "anxious", intensity: 0.35, at: 1764300012000 },
  {
    type: "turn_debug",
    debug: {
      turn: 1,
      topics: ["smoking"],
      acts: ["closed_question"],
      released: [{ id: "F-smoking", toStage: "vague", say: "Now and then.", because: "addressed:smoking" }],
      iceReleased: [],
      deflections: [],
    },
    commit: { revealed: [{ id: "F-smoking", stage: "vague" }], iceRevealed: [], unheard: [] },
    rapport: 0.37,
    affect: AFFECT,
    latency: { sttMs: 310, analyzeMs: 2, planMs: 1, llmFirstTokenMs: 380, ttsFirstAudioMs: 450, firstAudioMs: 1240 },
    snapshot: FIXTURE_SNAPSHOT,
  },
  // Student mode: no snapshot (CONTRACTS §2 0.3).
  { type: "session_ended", reason: "user" },
];
