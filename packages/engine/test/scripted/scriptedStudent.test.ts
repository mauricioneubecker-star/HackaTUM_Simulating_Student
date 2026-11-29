/**
 * #205 (MN): the scripted student builder. Every generated line is run through the rule analyzer and must be read as
 * the topic / act it aims at; scripts are deterministic, 10-14 lines and end on the closing line.
 */
import { describe, expect, it } from "vitest";
import type { QuestionTopic } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { allCases } from "./cases.js";
import { createRuleAnalyzer } from "../../src/director/analyzer.js";
import { buildCaseLexicon, effectiveFacts, topicsOfFact } from "../../src/director/caseView.js";
import { buildScriptedStudent, SCRIPT_MAX_LINES, SCRIPT_PHRASES, TOPIC_PHRASES } from "../../src/scripted/scriptedStudent.js";

const analyzer = createRuleAnalyzer();

describe("#205 phrase table: every topic phrase is read as its topic", () => {
  const topics = Object.keys(TOPIC_PHRASES) as QuestionTopic[];
  it.each(topics)("%s", async (topic) => {
    const a = await analyzer.analyze(TOPIC_PHRASES[topic], { previousTopics: [], caseLexicon: {} });
    expect(a.topics).toContain(topic);
  });

  it("fixed phrases carry their acts", async () => {
    const act = async (t: string) => (await analyzer.analyze(t, { previousTopics: [], caseLexicon: {} })).acts;
    expect(await act(SCRIPT_PHRASES.opener)).toEqual(expect.arrayContaining(["greeting", "open_question"]));
    expect(await act(SCRIPT_PHRASES.empathy)).toContain("empathy_statement");
    expect(await act(SCRIPT_PHRASES.warmUp)).toContain("empathy_statement");
    expect(await act(SCRIPT_PHRASES.warmUp2)).toContain("empathy_statement");
    expect(await act(SCRIPT_PHRASES.empathyShort)).toContain("empathy_statement");
    expect(await act(SCRIPT_PHRASES.empathyConcern)).toContain("empathy_statement");
    expect(await act(`${SCRIPT_PHRASES.reassureCatch} ${SCRIPT_PHRASES.medicationList}`)).toEqual(expect.arrayContaining(["reassurance", "asks_medication_list"]));
    expect(await act(SCRIPT_PHRASES.discrepancyTail)).toContain("points_out_discrepancy");
    expect(await act(SCRIPT_PHRASES.reassurance)).toContain("reassurance");
    expect(await act(SCRIPT_PHRASES.closing)).toContain("closing");
  });
});

describe("#205 buildScriptedStudent over all cases and personas", () => {
  for (const c of allCases()) {
    for (const p of c.personas) {
      it(`${c.caseId} / ${p.id}`, async () => {
        const s = buildScriptedStudent(c, p.id);
        expect(s.caseId).toBe(c.caseId);
        expect(s.personaId).toBe(p.id);
        expect(s.lines.length).toBeGreaterThanOrEqual(10);
        expect(s.lines.length).toBeLessThanOrEqual(SCRIPT_MAX_LINES);
        expect(s.lines.map((l) => l.n)).toEqual(s.lines.map((_, i) => i + 1));
        expect(new Set(s.lines.map((l) => l.text)).size).toBeGreaterThan(s.lines.length - 3);
        // Deterministic.
        expect(buildScriptedStudent(c, p.id)).toEqual(s);
        // The closing line is last and the only closing.
        const last = s.lines.at(-1)!;
        expect(last.text).toBe(SCRIPT_PHRASES.closing);
        expect(s.lines.slice(0, -1).filter((l) => l.purpose === "closing")).toEqual([]);

        const facts = new Map(effectiveFacts(c, p.id).map((f) => [f.id, f]));
        const lexicon = buildCaseLexicon(c, p.id);
        let previousTopics: QuestionTopic[] = [];
        for (const l of s.lines) {
          const a = await analyzer.analyze(l.text, { previousTopics, caseLexicon: lexicon, pertinentNegatives: c.medical.pertinentNegatives });
          const aimed = (l.targets ?? []).flatMap((id) => {
            const f = facts.get(id as `F-${string}`);
            return f ? topicsOfFact(f) : [];
          });
          if (["key fact", "risk factor", "lie probe", "untruth probe", "gated fact (rapport)"].includes(l.purpose)) {
            expect(a.topics.some((t) => aimed.includes(t)), `${l.n} ${l.text} -> ${a.topics}`).toBe(true);
          }
          if (l.purpose === "ICE: concern") expect(a.topics).toContain("concerns");
          if (l.purpose === "free release") expect(a.acts).toEqual(expect.arrayContaining(["greeting", "open_question"]));
          if (l.purpose.startsWith("empathy")) expect(a.acts).toContain("empathy_statement");
          if (l.purpose === "reassurance") expect(a.acts).toContain("reassurance");
          if (l.purpose === "closing") expect(a.acts).toContain("closing");
          if (l.purpose === "order") expect(l.text).toMatch(/X-ray|MRI|ECG|bloods/);
          previousTopics = a.topics;
        }
      });
    }
  }

  it("throws for an unknown persona", () => {
    expect(() => buildScriptedStudent(loadRepoCase("migraine-noaura-001"), "P-nope")).toThrow();
  });
});
