/** Hand-written TurnLogLine fixture builder for the T-CM7 tests (typed against the shared TurnLogLine). */
import type { TurnLogLine } from "@vip/shared";

/**
 * Build a valid TurnLogLine fixture.
 * @param over Field overrides.
 * @returns A clean line (turn 1, downplayer, one released fact).
 */
export function makeLine(over: Partial<TurnLogLine> = {}): TurnLogLine {
  return {
    v: "0.2",
    ts: "2026-11-28T10:00:00.000Z",
    sessionId: "s1",
    caseId: "angina-stable-001",
    personaId: "P-downplayer",
    mode: "eval",
    engine: "engine@test",
    models: { speaker: "template" },
    turn: 1,
    student: "Where do you feel the pain?",
    patientRaw: "In the middle of my chest. {F-pain}",
    patientHeard: "In the middle of my chest.",
    interrupted: false,
    topics: ["pain_site"],
    acts: [],
    analyzer: "rules",
    released: [{ id: "F-pain", toStage: "full", because: "asked" }],
    revealed: [{ id: "F-pain", stage: "full" }],
    iceRevealed: [],
    deflections: [],
    rapport: 0.4,
    affect: { anxiety: 0.2, irritation: 0.1, sadness: 0.1, pain: 0.2, embarrassment: 0, label: "neutral", intensity: 0.2 },
    latency: { endpointingMs: 0 } as TurnLogLine["latency"],
    tokens: { speakerIn: 0, speakerOut: 0 },
    events: [],
    ...over,
  };
}
