/**
 * #205 (MN): the scripted student played through the free path (real engine with `defaultDeps()`, `DIRECTOR=rules`,
 * TemplateSpeaker, no LLM call), like the #200 showcase. Migraine / Nina is pinned in detail; every other authored
 * case and persona and the committed generated cases are smoke-tested (no crash, releases, session ends).
 */
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, PatientEngine, PersonaId } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { effectiveFacts } from "../../src/director/caseView.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { NOOP_LLM_CLIENT } from "../../src/engine/llmClient.js";
import { buildScriptedStudent } from "../../src/scripted/scriptedStudent.js";
import { allCases } from "../scripted/cases.js";

/**
 * Play the built script on a fresh free engine.
 * @param caseFile Case.
 * @param personaId Persona.
 * @returns The engine and per-line release ids.
 */
async function play(caseFile: MvpCaseFile, personaId: PersonaId): Promise<{ e: PatientEngine; released: string[][]; exitLine?: string }> {
  const e = createEngineFactory(defaultDeps()).create({
    caseFile,
    personaId,
    llm: NOOP_LLM_CLIENT,
    config: { speaker: "template", speakerModel: "none", director: "rules" },
    sessionId: `scripted-${caseFile.caseId}-${personaId}`,
  });
  const opener = await e.open();
  e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
  const released: string[][] = [];
  let exitLine: string | undefined;
  for (const line of buildScriptedStudent(caseFile, personaId).lines) {
    const reply = await e.respond(line.text);
    const text = await collectText(reply);
    await reply.done;
    e.commit(reply.replyId, { heardText: text, interrupted: false });
    released.push([...reply.plan.releases.map((r) => `${r.id}:${r.toStage}`), ...reply.plan.iceReleases.map((r) => r.id)]);
    exitLine = reply.plan.end?.exitLine ?? exitLine;
  }
  return { e, released, exitLine };
}

describe("#205 scripted student, free rules path", () => {
  it("migraine / Nina: key facts released, lie caught, concern revealed, ends on the closing line", async () => {
    const c = loadRepoCase("migraine-noaura-001");
    const { e, released, exitLine } = await play(c, "P-overthinker");
    const all = released.flat();
    for (const id of ["F-headache:full", "F-duration:full", "F-severity:full", "F-nausea:full", "F-light:full", "F-onset:full"]) {
      expect(all, id).toContain(id);
    }
    expect(all).toContain("F-analgesics:untruth");
    expect(all).toContain("F-analgesics:corrected");
    expect(all.indexOf("F-analgesics:untruth")).toBeLessThan(all.indexOf("F-analgesics:corrected"));
    expect(all).toContain("I-concern");
    expect(all).toContain("F-impact:full");
    const snap = e.snapshot();
    expect(snap.facts["F-analgesics"]?.stage).toBe("corrected");
    expect(snap.ice["I-concern"]?.released).toBe(true);
    expect(snap.ended).toBe(true);
    expect(exitLine).toBe("Thank you. Honestly, I feel a lot better just having said all that.");
    // The closing line is the last one: nothing played after the session ended.
    expect(released.at(-1)).toEqual([]);
  });

  it("migraine / Lea: the truth comes at once, the concern is revealed", async () => {
    const { e, released } = await play(loadRepoCase("migraine-noaura-001"), "P-pragmatic");
    expect(released.flat()).toEqual(expect.arrayContaining(["F-analgesics:full", "F-impact:full", "I-concern"]));
    expect(e.snapshot().ended).toBe(true);
  });

  for (const c of allCases()) {
    for (const p of c.personas) {
      it(`smoke: ${c.caseId} / ${p.id}`, async () => {
        const { e, released } = await play(c, p.id);
        expect(released.flat().length).toBeGreaterThanOrEqual(5);
        const snap = e.snapshot();
        expect(snap.ended).toBe(true);
        // An untruth of the case is challenged by the script: it does not stay told.
        const facts = effectiveFacts(c, p.id);
        const target = facts.find((f) => f.untruth?.kind === "lie") ?? facts.find((f) => f.untruth);
        if (target) expect(snap.facts[target.id]?.stage, `${target.id} (${target.untruth!.kind})`).toBe("corrected");
        const stages = Object.values(snap.facts).map((f) => f.stage);
        expect(stages.filter((s) => s !== "hidden").length).toBeGreaterThanOrEqual(4);
      });
    }
  }
});
