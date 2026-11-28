import type { TurnLogLine } from "@vip/shared";
import { parseTurnLog } from "../report.js";
import { validId, type BenchSample, type VipEvidenceKind } from "./analysisTypes.js";

function nonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Validate only consumed log fields; writing time and latency are deliberately not speech timestamps. */
function validateLine(line: TurnLogLine): void {
  if (!line || typeof line !== "object" || line.v !== "0.2") throw new Error("Expected a TurnLogLine v0.2");
  for (const key of ["sessionId", "caseId", "personaId"] as const) {
    if (!validId(line[key])) throw new Error(`Invalid VIP ${key}`);
  }
  if (!line.personaId.startsWith("P-") || line.personaId.length <= 2) throw new Error("Invalid VIP personaId prefix");
  if (!Number.isInteger(line.turn) || line.turn < 0) throw new Error("Invalid VIP turn number");
  if (typeof line.student !== "string" || typeof line.patientHeard !== "string") throw new Error("Invalid VIP student/patientHeard text");
  if (!nonemptyString(line.engine)) throw new Error("Invalid VIP engine");
  if (!["voice", "text", "cli", "eval"].includes(line.mode)) throw new Error("Invalid VIP mode");
  if (!line.models || typeof line.models !== "object" || Array.isArray(line.models) || !nonemptyString(line.models.speaker)) {
    throw new Error("Invalid VIP models/speaker");
  }
  for (const value of Object.values(line.models)) if (value !== undefined && !nonemptyString(value)) throw new Error("Invalid VIP model name");
  if (line.pipeline !== undefined && !["cascade", "realtime"].includes(line.pipeline)) throw new Error("Invalid VIP pipeline");
}

/** A caller must label fake/replay/live explicitly; model labels are preserved, never interpreted as proof. */
export function normalizeVipLines(lines: readonly TurnLogLine[], kind: VipEvidenceKind, source?: string): BenchSample[] {
  if (!["fake", "replay", "live"].includes(kind)) throw new Error("VIP evidence kind must be fake, replay or live");
  const sessions = new Map<string, { sample: BenchSample; lastTurn: number }>();
  for (const line of lines) {
    validateLine(line);
    let session = sessions.get(line.sessionId);
    if (!session) {
      session = { lastTurn: -1, sample: {
        transcript: { source: "vip", id: line.sessionId, caseId: line.caseId, personaId: line.personaId,
          licence: "Not recorded in turn log", turns: [] },
        provenance: { kind, declaredBy: "caller", sourceFiles: source ? [source] : [], engines: [], models: [], modes: [], pipelines: [] },
      } };
      sessions.set(line.sessionId, session);
    }
    const { transcript, provenance } = session.sample;
    if (transcript.caseId !== line.caseId || transcript.personaId !== line.personaId) {
      throw new Error(`VIP session ${line.sessionId} changes case or persona`);
    }
    if (line.turn <= session.lastTurn) throw new Error(`VIP session ${line.sessionId} has duplicate or decreasing turn numbers`);
    session.lastTurn = line.turn;
    if (line.student.trim()) transcript.turns.push({ role: "clinician", text: line.student });
    if (line.patientHeard.trim()) transcript.turns.push({ role: "patient", text: line.patientHeard });
    if (!provenance.engines.includes(line.engine)) provenance.engines.push(line.engine);
    if (!provenance.modes.includes(line.mode)) provenance.modes.push(line.mode);
    if (line.pipeline && !provenance.pipelines.includes(line.pipeline)) provenance.pipelines.push(line.pipeline);
    const models = Object.fromEntries(Object.entries(line.models).filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))) as TurnLogLine["models"];
    if (!provenance.models.some((known) => JSON.stringify(known) === JSON.stringify(models))) provenance.models.push(models);
  }
  return [...sessions.values()].map((session) => session.sample);
}

export function normalizeVipTurnLog(text: string, kind: VipEvidenceKind, source = "log"): BenchSample[] {
  return normalizeVipLines(parseTurnLog(text, source), kind, source);
}
