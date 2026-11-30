/**
 * The one place that maps engine results onto a `TurnLogLine` (CONTRACTS §3; T-CM6 S1.0, moved here from T-CM2).
 * Pure apart from the `ts` timestamp. Called by the Encounter once per committed patient turn.
 */

import type { BuildTurnLogLine, BuildTurnLogLineArgs, TurnLogLine } from "@vip/shared";

/**
 * Drops `director.brain.raw` outside `mode: "eval"` (#120: raw brain text is eval / scenario diagnostics only).
 * @param director The turn's director block.
 * @param mode Log line mode.
 * @returns The block unchanged, or a copy without `brain.raw`.
 */
function forMode(director: NonNullable<TurnLogLine["director"]>, mode: TurnLogLine["mode"]): NonNullable<TurnLogLine["director"]> {
  if (mode === "eval" || !director.brain || director.brain.raw === undefined) return director;
  const { raw, ...brain } = director.brain;
  void raw;
  return { ...director, brain };
}

/**
 * Build one turn-log line.
 * @param args Mode, labels, snapshot, student text, reply + result, what was heard, commit result, latency, events.
 * @returns The JSON-serialisable log line (schema v0.2).
 */
export const buildTurnLogLine: BuildTurnLogLine = (args: BuildTurnLogLineArgs): TurnLogLine => {
  const { snapshot, reply, result, spoken, commit } = args;
  const plan = reply.plan;
  const usage = result.usage;
  return {
    v: "0.2",
    ts: new Date().toISOString(),
    sessionId: snapshot.sessionId,
    caseId: snapshot.caseId,
    personaId: snapshot.personaId,
    mode: args.mode,
    engine: args.engine,
    ...(args.pipeline ? { pipeline: args.pipeline } : {}),
    models: args.models,
    turn: reply.turn,
    student: args.student,
    patientRaw: result.raw,
    patientHeard: spoken.heardText.trim(), // no trailing space from the canary cut's sentence-wise forwarding (#49)
    interrupted: spoken.interrupted,
    topics: plan.analysis.topics,
    acts: plan.analysis.acts,
    analyzer: plan.analysis.source,
    released: plan.releases.map((r) => ({ id: r.id, toStage: r.toStage, because: r.because })),
    revealed: commit.revealed,
    iceRevealed: commit.iceRevealed,
    iceReleased: plan.iceReleases.map((r) => r.id), // §3 0.3.7 (#218): planned ICE, heard or not
    deflections: plan.deflections,
    rapport: plan.rapport,
    affect: plan.affect,
    ...(reply.tts.instructions ? { ttsInstructions: reply.tts.instructions } : {}),
    ...(reply.tts.voice ? { ttsVoice: reply.tts.voice } : {}),
    latency: args.latency,
    tokens: {
      speakerIn: usage.inputTokens,
      speakerOut: usage.outputTokens,
      ...(usage.cachedTokens !== undefined ? { speakerCached: usage.cachedTokens } : {}),
    },
    ...(args.director ? { director: forMode(args.director, args.mode) } : {}),
    ...(args.withheld?.length ? { withheld: args.withheld } : {}),
    ...(args.filler ? { filler: args.filler } : {}),
    ...(result.speculation ? { speculation: { ...result.speculation } } : {}), // #218: absent with the switch off
    events: args.events ?? [],
  };
};
