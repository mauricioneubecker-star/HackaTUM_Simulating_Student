/**
 * #157 / #166 free offline check: every repo persona through the same scripted 30-turn warm exchange (rule Director,
 * template speaker, real persona factory and affect model; no LLM call). Counts per persona the cue turns, the
 * distinct (zone × rendered mood) states and the voice bands, and prints the table (vitest output). Targets from the
 * #157 brief: 2–8 cue turns and more than one voice band per persona. Re-run after tuning presets: `npx vitest run
 * packages/engine/test/affect/zoneArc.test.ts`.
 */
import { describe, expect, it } from "vitest";
import type { PersonaId } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { renderAffect } from "../../src/affect/zone.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { NOOP_LLM_CLIENT } from "../../src/engine/llmClient.js";

/** A warm, case-agnostic history (greeting, empathy, reassurance, summaries, small talk) with two small slips. */
export const WARM_SCRIPT: readonly string[] = [
  "Hello, my name is Alex, I'm one of the students here. What brings you in today?",
  "I see. Tell me more about that.",
  "That sounds really unpleasant, I'm sorry.",
  "When did it start?",
  "How often does it happen?",
  "Does anything make it better or worse?",
  "I can imagine that's been worrying.",
  "Do you take any medication?",
  "Do you smoke?",
  "How much alcohol do you drink?",
  "Don't worry, we're going to work this out together.",
  "Lovely weather today, isn't it?",
  "Any illnesses in your family?",
  "Any history of hypertension or hyperlipidaemia?",
  "Is there anything else bothering you?",
  "Let me recap what you told me so far.",
  "Have you had any fever?",
  "Any problems with your breathing?",
  "I understand, that must be hard for you.",
  "How are you sleeping?",
  "How is your appetite?",
  "It's okay, lots of people feel this way.",
  "Is there anything you're worried it might be?",
  "I'm sorry, that sounds difficult.",
  "To sum up, you've had this for a while and it's been getting to you.",
  "Did you see the match last night?",
  "What do you do for work?",
  "Thank you, that's really helpful. We're going to find out what's going on.",
  "Is there anything you'd like to ask me?",
  "That's all from me, take care.",
];

const PERSONAS: ReadonlyArray<[caseId: string, personaId: string]> = [
  ["angina-stable-001", "P-downplayer"],
  ["angina-stable-001", "P-worrier"],
  ["pneumonia-cap-001", "P-chatty"],
  ["pneumonia-cap-001", "P-withdrawn"],
  ["t2dm-newonset-001", "P-impatient"],
  ["t2dm-newonset-001", "P-distrustful"],
];

const POSITIVE = new Set(["happy", "warm", "playful", "curious", "supportive", "surprised", "laughter"]);

/** Per-persona numbers of the warm run. */
interface ArcStats {
  persona: string;
  style: string;
  turns: number;
  cueTurns: number;
  cues: string[];
  states: number;
  bands: string[];
  zones: string[];
}

/**
 * Runs the warm script for one persona.
 * @param caseId Repo case.
 * @param personaId Persona.
 * @returns Counts of the run.
 */
async function runArc(caseId: string, personaId: string): Promise<ArcStats> {
  const engine = createEngineFactory(defaultDeps()).create({
    caseFile: loadRepoCase(caseId),
    personaId: personaId as PersonaId,
    llm: NOOP_LLM_CLIENT,
    config: { speaker: "template", speakerModel: "none", director: "rules" },
    sessionId: `arc-${personaId}`,
  });
  const opener = await engine.open();
  engine.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
  const baseline = engine.profile.voice.baselineAffect!;
  const states = new Set<string>();
  const bands = new Set<string>();
  const zones = new Set<string>();
  const cues: string[] = [];
  let turns = 0;
  for (const line of WARM_SCRIPT) {
    const r = await engine.respond(line);
    engine.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
    turns += 1;
    const shown = renderAffect(r.plan.affect, baseline);
    states.add(`${shown.zone}×${shown.mood}`);
    bands.add(shown.band);
    zones.add(shown.zone ?? "none");
    if (POSITIVE.has(r.plan.affect.label)) cues.push(`${r.turn}:${r.plan.affect.label}`);
    if (r.plan.end) break;
  }
  return {
    persona: personaId,
    style: engine.profile.style ?? "?",
    turns,
    cueTurns: cues.length,
    cues,
    states: states.size,
    bands: [...bands].sort(),
    zones: [...zones].sort(),
  };
}

describe("#157 / #166 offline check: warm 30-turn exchange per persona", () => {
  it("2–8 cue turns and more than one voice band per persona", async () => {
    const rows: ArcStats[] = [];
    for (const [c, p] of PERSONAS) rows.push(await runArc(c, p));
    console.log(
      ["persona | style | turns | cue turns | (zone × mood) states | voice bands | zones | cues"]
        .concat(rows.map((r) => `${r.persona} | ${r.style} | ${r.turns} | ${r.cueTurns} | ${r.states} | ${r.bands.join(",")} | ${r.zones.join(",")} | ${r.cues.join(" ")}`))
        .join("\n"),
    );
    for (const r of rows) {
      expect(r.cueTurns, r.persona).toBeGreaterThanOrEqual(2);
      expect(r.cueTurns, r.persona).toBeLessThanOrEqual(8);
      expect(r.bands.length, r.persona).toBeGreaterThan(1);
    }
  });
});
