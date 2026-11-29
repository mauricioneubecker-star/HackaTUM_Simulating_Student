/** Personality pin (#219, T-CM115): enters the pipeline before binding, changes the case id, and leaves the drawn path untouched. Free: fake LLM. */
import { describe, expect, it } from "vitest";
import type { CachedLlm } from "../src/llm.js";
import { overrideFromOcean, pinnedCaseId } from "../src/persona/pin.js";
import { loadRows, samplePersona } from "../src/persona/sample.js";
import { createRealStages } from "../src/stages-real.js";
import type { StageContext } from "../src/types.js";

const GOOD = {
  biography: "Grew up near Münster, trained as a clerk, loves long evenings in the garden with his wife.",
  yearsInCurrentJob: 12, children: [{ firstName: "Lena", age: 27, livesWithPerson: false }], partnerLivesWithPerson: true,
  family: "Married, one grown daughter who lives in Hamburg.", hobbies: ["gardening", "cycling"], speechStyle: "Calm, short sentences, a dry sense of humour.",
};

/**
 * Stage context whose LLM records the requests and answers with a valid enrichment.
 * @param seen Collects the request messages.
 * @returns The context.
 */
function ctxOf(seen: string[]): StageContext {
  const llm = { model: "fake", call: async (req: { messages: { content: string }[] }) => { seen.push(req.messages.map((m) => m.content).join("\n")); return { output: GOOD }; } } as unknown as CachedLlm;
  return { disease: "angina-stable", row: 0, seed: 7, llm, recordInput: () => {}, recordPrompt: () => {}, recordModel: () => {}, recordFindings: () => {} };
}

describe("personality pin", () => {
  it("drawn path: no override gives exactly the sampled OCEAN and behaviour and the plain case id", async () => {
    const seen: string[] = [];
    const p = await createRealStages().persona(ctxOf(seen));
    const drawn = samplePersona(loadRows(), 7, 0);
    expect(p.personality.ocean).toEqual(drawn.ocean);
    expect(p.personality.behaviour).toEqual(drawn.behaviour);
    expect(pinnedCaseId("gen-angina-stable-r0-s7")).toBe("gen-angina-stable-r0-s7");
  });

  it("a pin replaces OCEAN and behaviour before enrichment and binding", async () => {
    const override = overrideFromOcean({ O: 30, C: 80, E: 20, A: 25, N: 79 }, 7, 0);
    const seen: string[] = [];
    const p = await createRealStages({ personalityOverride: override }).persona(ctxOf(seen));
    expect(p.personality.ocean).toEqual(override.ocean);
    expect(p.personality.behaviour).toEqual(override.behaviour);
    expect(seen[0]).toContain("O30 C80 E20 A25 N79");
  });

  it("clamps custom scores and derives the behaviour deterministically", () => {
    const a = overrideFromOcean({ O: 5, C: 99, E: 50.4, A: 50, N: 50 }, 7, 0);
    expect(a.ocean).toEqual({ O: 20, C: 80, E: 50, A: 50, N: 50 });
    expect(overrideFromOcean(a.ocean, 7, 0)).toEqual(a);
  });

  it("the case id carries a stable pin suffix that differs per personality", () => {
    const a = overrideFromOcean({ O: 30, C: 80, E: 20, A: 25, N: 79 }, 7, 0);
    const b = overrideFromOcean({ O: 31, C: 80, E: 20, A: 25, N: 79 }, 7, 0);
    expect(pinnedCaseId("gen-x-r0-s7", a)).toMatch(/^gen-x-r0-s7-o[0-9a-f]{8}$/);
    expect(pinnedCaseId("gen-x-r0-s7", a)).toBe(pinnedCaseId("gen-x-r0-s7", { ocean: { ...a.ocean }, behaviour: { ...a.behaviour } }));
    expect(pinnedCaseId("gen-x-r0-s7", a)).not.toBe(pinnedCaseId("gen-x-r0-s7", b));
  });
});
