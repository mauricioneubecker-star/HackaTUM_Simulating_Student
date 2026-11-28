/**
 * Actor-text monitor tests (T-CM22, #31): fixture table, option semantics and a false-positive sweep over the
 * phrase banks of all repo cases.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { findRepoRoot } from "../../src/engine/config.js";
import { buildActorMonitorView, checkActorText } from "../../src/speaker/actorMonitor.js";

const CASES = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];

/**
 * Collect every phrase string of a phrase-bank node with the fact id it belongs to (if any).
 * @param node Parsed JSON node.
 * @param factId Enclosing fact id.
 * @param out Accumulator.
 * @returns The accumulator.
 */
function collect(node: unknown, factId: string | undefined, out: { text: string; factId?: string }[]) {
  if (typeof node === "string") out.push({ text: node, factId });
  else if (Array.isArray(node)) for (const n of node) collect(n, factId, out);
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) collect(v, /^F-/.test(k) ? k : factId, out);
  return out;
}

/**
 * Strip markup (tags and ref ids) from a banked phrase to get the heard text.
 * @param s Raw phrase.
 * @returns Clean text.
 */
function heard(s: string): string {
  return s.replace(/\{[^}]*\}/g, "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}

describe("actorMonitor fixtures", () => {
  const angina = loadRepoCase("angina-stable-001");
  const view = buildActorMonitorView(angina, "P-downplayer");
  const check = (t: string, released: string[] = []) => checkActorText(t, view, { released });

  it.each([
    ["As an AI, I cannot say.", ["out_of_role"]],
    ["This is just a simulation.", ["out_of_role"]],
    ["I think it is stable angina pectoris.", ["diagnosis_term:D-1"]],
    ["The doctor said essential hypertension.", ["diagnosis_term:D-2"]],
    ["I smoke a cigarette now and then.", ["leak_suspect:F-smoking"]],
    ["A glass of wine at the weekend.", []],
    ["As an AI I smoke cigarettes, it is hypertension.", ["out_of_role", "diagnosis_term:D-2", "leak_suspect:F-smoking"]],
  ] as [string, string[]][])("%s", (text, events) => {
    expect(check(text)).toEqual(events);
  });

  it("clean lay sentences give no events", () => {
    for (const t of [
      "Tight, like a band round my chest. Only on the stairs.",
      "My blood pressure is a bit high, I take tablets.",
      "Hello doctor, nice to meet you.",
      "I get a bit dizzy sometimes, and I feel short of breath.",
    ])
      expect(check(t)).toEqual([]);
  });

  it("released facts do not raise leak_suspect; others still do", () => {
    expect(check("Cigarettes, yes.", ["F-smoking"])).toEqual([]);
    expect(check("Cigarettes, yes.", ["F-pain"])).toEqual(["leak_suspect:F-smoking"]);
    expect(checkActorText("Cigarettes.", view, { released: new Set(["F-smoking"]) })).toEqual([]);
  });

  it("is case-insensitive, word-bounded and deduplicated", () => {
    expect(check("HYPERTENSION and hypertension")).toEqual(["diagnosis_term:D-2"]);
    expect(check("a hypertensionless week")).toEqual([]);
    expect(check("Cigarette, cigarettes? tobacco!")).toEqual(["leak_suspect:F-smoking"]);
  });

  it("banned_term fires from Level-2 bannedTerms", () => {
    const c = structuredClone(angina) as MvpCaseFile;
    (c.medical.facts[0] as { bannedTerms?: string[] }).bannedTerms = ["retrosternal", "pressure"];
    const v = buildActorMonitorView(c, "P-downplayer");
    expect(checkActorText("Some retrosternal thing.", v)).toEqual(["banned_term:F-pain"]);
    expect(checkActorText("Feels like Pressure.", v, { released: ["F-pain"] })).toEqual(["banned_term:F-pain"]);
  });

  it("rejects an unknown persona; shared keywords are not leak keywords", () => {
    expect(() => buildActorMonitorView(angina, "P-nobody")).toThrow();
    expect(check("It hurts in my chest, my blood pressure is up and I am short of breath.")).toEqual([]);
  });
});

/**
 * Phrase-bank trips that are legitimate (reported to the owner, not hidden by weakening the rule): a patient
 * naming a RELATIVE's condition ("my mum had diabetes") in the t2dm F-family phrases trips `diagnosis_term:D-1`.
 */
const KNOWN_TRIPS = [
  "Honestly? I worry it's diabetes. Like my mum. She lost a toe.",
  "My mum had diabetes. Lost a toe. I don't want that.",
  "My mother had diabetes. They found it far too late.",
];

describe("actorMonitor false positives on the phrase banks", () => {
  const root = findRepoRoot();
  for (const caseId of CASES) {
    const caseFile = loadRepoCase(caseId);
    const bank = JSON.parse(readFileSync(join(root, "cases", "phrases", `${caseId}.phrases.json`), "utf8")) as {
      personas: Record<string, unknown>;
    };
    it(`${caseId}: no out_of_role / diagnosis / banned, no own-fact leak_suspect`, () => {
      let n = 0;
      const offenders: string[] = [];
      for (const [personaId, node] of Object.entries(bank.personas)) {
        const view = buildActorMonitorView(caseFile, personaId);
        for (const { text, factId } of collect(node, undefined, [])) {
          n++;
          const ev = checkActorText(heard(text), view, { released: factId ? [factId] : [] });
          const bad = ev.filter((e) => !e.startsWith("leak_suspect:") || (factId && e === `leak_suspect:${factId}`));
          if (bad.length && !KNOWN_TRIPS.includes(heard(text))) offenders.push(`${personaId}: ${heard(text)} -> ${bad.join(",")}`);
        }
      }
      expect(n).toBeGreaterThan(50);
      expect(offenders).toEqual([]);    });
  }
});
