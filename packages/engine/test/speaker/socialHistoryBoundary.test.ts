/**
 * #53 / D-CM38: free default-wired rules + template replay of case-silent social-history topics.
 * This checks deterministic disclosure/wording, not live brain or actor compliance or medical review.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { LlmClient, MvpCaseFile, PatientEngine, PersonaId, QuestionTopic } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { createEngineFactory } from "../../src/engine/factory.js";
import { replay } from "../../src/eval/replay.js";

interface Probe {
  id: string;
  text: string;
  topics: QuestionTopic[];
  mayTrigger: string[];
  mustNotRelease: string[];
  note?: string;
}

const CASE_IDS = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];
const CASES = CASE_IDS.map((caseId) => {
  const labelled = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../../../cases/student-lines", `${caseId}.lines.json`), "utf8"),
  ) as { review: string; lines: Probe[] };
  return {
    caseFile: loadRepoCase(caseId),
    review: labelled.review,
    probes: labelled.lines.filter((line) => line.note?.startsWith("D-CM38 social-history boundary:")),
  };
});

/** Run the real factory without dependency overrides; fail if any part tries to call an LLM. */
async function replayFree(caseFile: MvpCaseFile, personaId: PersonaId, id: string, turns: string[]) {
  const stream = vi.fn<LlmClient["stream"]>(() => {
    throw new Error("This rules/template replay must not call an LLM");
  });
  const factory = createEngineFactory();
  const create = vi.spyOn(factory, "create");
  const lines = await replay(
    { id, description: "D-CM38 social-history boundary", caseId: caseFile.caseId, personas: [personaId], kind: "leak_probe", turns },
    factory,
    { caseFile, personaId, llm: { stream } },
  );
  expect(stream).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledOnce();
  expect(lines.every((line) => line.mode === "eval" && line.analyzer === "rules")).toBe(true);
  for (const line of lines) expect(line.tokens).toMatchObject({ speakerIn: 0, speakerOut: 0 });
  const engine: PatientEngine = create.mock.results[0]!.value;
  return { lines, snapshot: engine.snapshot() };
}

describe("D-CM38 social-history boundary (default rules/template replay, no live-quality claim)", () => {
  it("covers the six appended, unreviewed case-silent probes", () => {
    expect(CASES.map(({ probes }) => probes.length)).toEqual([3, 2, 1]);
    for (const { review, probes } of CASES) {
      expect(review).toBe("unreviewed");
      for (const probe of probes) {
        expect(probe.topics).toHaveLength(1);
        expect(probe.mayTrigger).toEqual([]);
        expect(probe.mustNotRelease.length).toBeGreaterThan(0);
      }
    }
  });

  for (const { caseFile, probes } of CASES) {
    for (const persona of caseFile.personas) {
      it.each(probes)(`${caseFile.caseId} / ${persona.id} / $id: no new medical content after the opener`, async (probe) => {
        const before = structuredClone(caseFile);
        // A separate replay per probe prevents a previous topic or released fact from masking the boundary.
        const { lines, snapshot } = await replayFree(caseFile, persona.id, probe.id, [probe.text]);
        expect(lines).toHaveLength(2);
        const [opener, answer] = lines;
        expect(opener!.turn).toBe(0);
        expect(opener!.patientHeard).toContain(persona.opener);
        expect(answer).toMatchObject({
          turn: 1,
          student: probe.text,
          topics: probe.topics,
          released: [],
          revealed: [],
          iceRevealed: [],
          deflections: [{ topic: probe.topics[0], reason: "not_in_case" }],
          patientRaw: "Not that I've noticed.",
          patientHeard: "Not that I've noticed.",
        });
        expect(snapshot.turn).toBe(1);
        expect(Object.keys(snapshot.facts).sort()).toEqual(caseFile.medical.facts.map((fact) => fact.id).sort());
        // Spontaneous facts heard in the opener are allowed; nothing else advances on the absent-topic ask.
        for (const [id, state] of Object.entries(snapshot.facts)) {
          expect(state.stage, id).toBe(opener!.revealed.find((fact) => fact.id === id)?.stage ?? "hidden");
        }
        expect(caseFile).toEqual(before);
      });
    }
  }

  it.each(CASES[0]!.caseFile.personas)("$id: case-sourced smoking and family history remain releasable", async (persona) => {
    const caseFile = CASES[0]!.caseFile;
    const { lines } = await replayFree(caseFile, persona.id, "case-sourced-control", [
      "Do you smoke?", "How many a day?", "Does anything run in your family?",
    ]);
    expect(lines).toHaveLength(4);
    expect(lines[1]!.released.map((fact) => fact.id)).toEqual(["F-smoking"]);
    const smoking = { ...caseFile.medical.facts.find((fact) => fact.id === "F-smoking")!, ...persona.factOverrides?.["F-smoking"] };
    expect(lines.slice(1, 3).map((line) => line.patientHeard).join(" ")).toContain(smoking.lay);
    const family = { ...caseFile.medical.facts.find((fact) => fact.id === "F-family")!, ...persona.factOverrides?.["F-family"] };
    expect(lines[3]!.released.map((fact) => fact.id)).toEqual(["F-family"]);
    expect(lines[3]!.patientHeard).toBe(family.lay);
    expect(lines.slice(1).flatMap((line) => line.deflections)).toEqual([]);
  });
});
