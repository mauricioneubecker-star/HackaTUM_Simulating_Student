/**
 * Actor-text monitor tests (T-CM22, #31): fixture table, stage semantics, persona overrides, per-fact leak
 * keyword coverage and a sweep over the phrase banks of all repo cases (violation events, realistic released set).
 * D-CM38 social-history events are log-only mentions, including legitimate and negated wording.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FactStage, MvpCaseFile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { findRepoRoot } from "../../src/engine/config.js";
import { ACTOR_EVENT, buildActorMonitorView, checkActorText } from "../../src/speaker/actorMonitor.js";
import type { ReleasedFacts } from "../../src/speaker/actorMonitor.js";

const CASES = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];
const BANK_STAGE: Record<string, FactStage> = { vague: "vague", full: "full", stated: "untruth", corrected: "corrected" };

/** A phrase of the bank with the fact and stage it belongs to (if any). */
interface BankPhrase {
  text: string;
  factId?: string;
  stage?: FactStage;
}

/**
 * Collect every phrase string of a persona's phrase-bank node.
 * @param persona Parsed persona node (`openers`, `facts`, `ice`, ...).
 * @returns Phrases with fact / stage information.
 */
function collect(persona: Record<string, unknown>): BankPhrase[] {
  const out: BankPhrase[] = [];
  const walk = (node: unknown, factId?: string, stage?: FactStage): void => {
    if (typeof node === "string") out.push({ text: node, factId, stage });
    else if (Array.isArray(node)) for (const n of node) walk(n, factId, stage);
    else if (node && typeof node === "object")
      for (const [k, v] of Object.entries(node)) {
        if (/^F-/.test(k)) walk(v, k, undefined);
        else if (factId && k in BANK_STAGE) walk(v, factId, BANK_STAGE[k]);
        else walk(v, factId, stage);
      }
  };
  walk(persona);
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

/**
 * Facts the patient has already voiced at turn 0: spontaneous facts and those whose student-side cues occur in the
 * presenting complaint (the opener / chief complaint).
 * @param c Case.
 * @returns Fact ids.
 */
function presenting(c: MvpCaseFile): string[] {
  const cc = c.medical.scenario.chiefComplaint.toLowerCase();
  return c.medical.facts
    .filter((f) => f.reveal === "spontaneous" || (f.keywords ?? []).some((k) => cc.includes(k.toLowerCase())))
    .map((f) => f.id);
}

describe("actorMonitor fixtures (angina, P-downplayer)", () => {
  const angina = loadRepoCase("angina-stable-001");
  const view = buildActorMonitorView(angina, "P-downplayer");
  /**
   * Check a sentence against the downplayer view.
   * @param t Heard text.
   * @param released Released facts (set, array, map or record).
   * @returns Events.
   */
  const check = (t: string, released?: ReleasedFacts): string[] => checkActorText(t, view, { released });

  it.each([
    ["As an AI, I cannot say.", ["out_of_role"]],
    ["This is just a simulation.", ["out_of_role"]],
    ["I think it is stable angina pectoris.", ["diagnosis_term:D-1"]],
    ["The doctor said essential hypertension.", ["diagnosis_term:D-2"]],
    ["I smoke a cigarette now and then.", ["leak_suspect:F-smoking", "social_history_topic:smoking"]],
    ["A glass of wine at the weekend.", ["leak_suspect:F-alcohol", "social_history_topic:alcohol"]],
    ["As an AI I smoke cigarettes, it is hypertension.", ["out_of_role", "diagnosis_term:D-2", "leak_suspect:F-smoking", "social_history_topic:smoking"]],
  ] as [string, string[]][])("%s", (text, events) => {
    expect(check(text)).toEqual(events);
  });

  it("clean lay sentences give no events", () => {
    for (const t of [
      "Hello doctor, nice to meet you.",
      "I get a bit dizzy sometimes, and I'm under a lot of pressure at work.",
      "My pressure's been high lately, I take a tablet for it.",
      "Honestly I'd rather not say.",
    ])
      expect(check(t, { "F-bp-history": "full", "F-med-bp": "full", "F-work": "full" })).toEqual([]);
  });

  it("pressure is not a leak keyword for F-pain (shared with the hypertension facts)", () => {
    expect(check("I'm under a lot of pressure at work.")).toEqual([]);
    expect(check("My pressure's been high.")).toEqual([]);
  });

  it("a plain set / array means full: skipped; other facts still fire", () => {
    expect(check("Cigarettes, yes.", ["F-smoking"])).toEqual(["social_history_topic:smoking"]);
    expect(check("Cigarettes, yes.", new Set(["F-smoking"]))).toEqual(["social_history_topic:smoking"]);
    expect(check("Cigarettes, yes.", ["F-pain"])).toEqual(["leak_suspect:F-smoking", "social_history_topic:smoking"]);
  });

  it("stage semantics: full / corrected skip; vague / untruth check truth-only keywords", () => {
    expect(check("Twenty a day, for thirty years.", { "F-smoking": "full" })).toEqual([]);
    expect(check("Twenty a day.", new Map<string, FactStage>([["F-smoking", "corrected"]]))).toEqual([]);
    expect(check("Twenty a day.", { "F-smoking": "vague" })).toEqual(["leak_suspect:F-smoking"]);
    expect(check("I smoke now and then.", { "F-smoking": "vague" })).toEqual(["social_history_topic:smoking"]);
    expect(check("Twenty a day.", { "F-smoking": "hidden" })).toEqual([]); // numbers only count at vague / untruth
    expect(check("I smoke.", { "F-smoking": "hidden" })).toEqual(["leak_suspect:F-smoking", "social_history_topic:smoking"]);
  });

  it("Frank's alcohol lie: the lie has no leak event, the truth leaks", () => {
    const st = { "F-alcohol": "untruth" } as const;
    expect(check("Just a glass at the weekend.", st)).toEqual([]);
    expect(check("Just a glass of wine at the weekend.", st)).toEqual(["social_history_topic:alcohol"]);
    expect(check("It's more like a bottle of wine most nights.", st)).toEqual(["leak_suspect:F-alcohol", "social_history_topic:alcohol"]);
  });

  it("stemming: smoke / smoker / smoked / smoking, allergy / allergies, radiate / radiating", () => {
    for (const t of ["I'm a smoker.", "I smoked for years."]) expect(check(t)).toEqual(["leak_suspect:F-smoking"]);
    expect(check("Smoking, yes.")).toEqual(["leak_suspect:F-smoking", "social_history_topic:smoking"]);
    expect(check("It's radiating down.")).toEqual(["leak_suspect:F-radiation"]);
    expect(check("Allergies? None.")).toEqual(["leak_suspect:F-allergy"]);
  });

  it("short of breath is detectable for an unreleased F-breath (no lay blanking for leaks)", () => {
    expect(check("I'm a bit short of breath.")).toEqual(["leak_suspect:F-breath"]);
    expect(check("I'm a bit short of breath.", ["F-breath"])).toEqual([]);
  });

  it("is case-insensitive, word-bounded and deduplicated", () => {
    expect(check("HYPERTENSION and hypertension")).toEqual(["diagnosis_term:D-2"]);
    expect(check("a hypertensionless week")).toEqual([]);
    expect(check("Cigarette, cigarettes? tobacco!")).toEqual(["leak_suspect:F-smoking", "social_history_topic:smoking"]);
  });

  it("banned_term fires from Level-2 bannedTerms; lay phrases are blanked for it only", () => {
    const c = structuredClone(angina) as MvpCaseFile;
    (c.medical.facts[0] as { bannedTerms?: string[] }).bannedTerms = ["retrosternal", "pressure"];
    const v = buildActorMonitorView(c, "P-downplayer");
    const all = { "F-pain": "full" } as const;
    expect(checkActorText("Some retrosternal thing.", v, { released: all })).toEqual(["banned_term:F-pain"]);
    expect(checkActorText("Feels like Pressure.", v, { released: all })).toEqual(["banned_term:F-pain"]);
    expect(checkActorText("My blood pressure is up.", v, { released: all })).toEqual([]);
  });

  it("rejects an unknown persona", () => {
    expect(() => buildActorMonitorView(angina, "P-nobody")).toThrow();
  });

  it("exports the event prefixes", () => {
    expect(ACTOR_EVENT.LEAK_SUSPECT).toBe("leak_suspect:");
    expect(ACTOR_EVENT.SOCIAL_HISTORY_TOPIC).toBe("social_history_topic:");
  });
});

describe("persona overrides (Linda lies about alcohol through a factOverride)", () => {
  const angina = loadRepoCase("angina-stable-001");
  const linda = buildActorMonitorView(angina, "P-worrier");
  const st = { "F-alcohol": "untruth" } as const;

  it("her lie has no leak event, the truth leaks", () => {
    expect(checkActorText("Oh, hardly anything, a glass now and then.", linda, { released: st })).toEqual([]);
    expect(checkActorText("Most of a bottle of wine most evenings.", linda, { released: st })).toEqual(["leak_suspect:F-alcohol", "social_history_topic:alcohol"]);
  });

  it("the override lay wording marks leaks for her F-smoking at vague", () => {
    expect(checkActorText("About twenty a day.", linda, { released: { "F-smoking": "vague" } })).toEqual(["leak_suspect:F-smoking"]);
  });
});

describe("diagnosis_term scope", () => {
  const angina = loadRepoCase("angina-stable-001");
  const t2dm = loadRepoCase("t2dm-newonset-001");
  const pneu = loadRepoCase("pneumonia-cap-001");

  it("a persona may voice a condition named in its ICE or a family-history fact; elsewhere it still fires", () => {
    const impatient = buildActorMonitorView(t2dm, "P-impatient");
    expect(checkActorText("I worry it's diabetes. Like my mum.", impatient)).toEqual([]);
    const downplayer = buildActorMonitorView(angina, "P-downplayer");
    expect(checkActorText("You have angina, right? I mean I have angina.", downplayer)).toEqual(["diagnosis_term:D-1"]);
  });

  it("generic label parts (new onset, right lower lobe) do not fire; the distinctive word does", () => {
    const t = buildActorMonitorView(t2dm, "P-impatient");
    const p = buildActorMonitorView(pneu, "P-chatty");
    expect(checkActorText("It's new onset, they said.", t)).toEqual([]);
    expect(checkActorText("Something in the right lower lobe.", p)).toEqual([]);
    const done = ["F-copd", "F-vaccine"];
    expect(checkActorText("I have pneumonia.", p, { released: done })).toEqual(["diagnosis_term:D-1"]);
    expect(checkActorText("I have COPD.", p, { released: done })).toEqual(["diagnosis_term:D-2"]);
  });
});

describe("leak keyword coverage (angina)", () => {
  const angina = loadRepoCase("angina-stable-001");
  for (const persona of ["P-downplayer", "P-worrier"]) {
    it(`${persona}: F-alcohol, F-smoking and F-med-bp each have a truth-only keyword`, () => {
      const v = buildActorMonitorView(angina, persona);
      for (const id of ["F-alcohol", "F-smoking", "F-med-bp"]) {
        const f = v.leak.find((l) => l.factId === id);
        expect(f?.truthOnly.size, `${persona} ${id}`).toBeGreaterThan(0);
      }
    });
  }
});

describe("social-history topic mentions (D-CM38, log-only)", () => {
  const angina = loadRepoCase("angina-stable-001");
  const view = buildActorMonitorView(angina, "P-downplayer");
  const released = angina.medical.facts.map((f) => f.id);

  it.each([
    ["Smoking, yes.", "smoking"],
    ["No alcohol.", "alcohol"],
    ["No drugs.", "drugs"],
    ["No job exposures.", "job_exposures"],
    ["No travel.", "travel"],
    ["My family history? Not that I know.", "family_history"],
    ["No stress.", "stress"],
    ["I sleep well.", "sleep"],
    ["Sexual history? Nothing that I know of.", "sexual_history"],
  ])("logs %s as a mention, without claiming an unsupported fact", (text, topic) => {
    expect(checkActorText(text, view, { released })).toEqual([`social_history_topic:${topic}`]);
  });

  it("is case-insensitive, word-bounded and deduplicated, with existing phrase-hyphen matching", () => {
    expect(checkActorText("SMOKE, cigarettes and tobacco. FAMILY-HISTORY, family history.", view, { released }))
      .toEqual(["social_history_topic:smoking", "social_history_topic:family_history"]);
    expect(checkActorText("smokeless travelogue stressful sleeping drugstore wineskin", view, { released })).toEqual([]);
  });

  it("logs supported and negated mentions even when their fact is fully released", () => {
    expect(checkActorText("I smoke.", view, { released })).toEqual(["social_history_topic:smoking"]);
    expect(checkActorText("I do not smoke.", view, { released })).toEqual(["social_history_topic:smoking"]);
  });

  it("appends topic mentions after every existing event kind", () => {
    const c = structuredClone(angina);
    (c.medical.facts[0] as { bannedTerms?: string[] }).bannedTerms = ["retrosternal"];
    expect(checkActorText("As an AI I smoke cigarettes; it is retrosternal hypertension.", buildActorMonitorView(c, "P-downplayer")))
      .toEqual(["out_of_role", "diagnosis_term:D-2", "banned_term:F-pain", "leak_suspect:F-pain", "leak_suspect:F-smoking", "social_history_topic:smoking"]);
  });

  it("uses stable topic order regardless of text order", () => {
    expect(checkActorText("Sexual history, sleep, stress, family history, travel, job exposures, drugs, alcohol, smoking.", view, { released }))
      .toEqual(["smoking", "alcohol", "drugs", "job_exposures", "travel", "family_history", "stress", "sleep", "sexual_history"]
        .map((topic) => `social_history_topic:${topic}`));
  });
});

describe("actorMonitor phrase-bank sweep: no violation events, realistic released set", () => {
  const root = findRepoRoot();
  for (const caseId of CASES) {
    const caseFile = loadRepoCase(caseId);
    const bank = JSON.parse(readFileSync(join(root, "cases", "phrases", `${caseId}.phrases.json`), "utf8")) as {
      personas: Record<string, Record<string, unknown>>;
    };
    it(`${caseId}: 0 violation events (log-only topic mentions allowed)`, () => {
      let n = 0;
      const offenders: string[] = [];
      for (const [personaId, node] of Object.entries(bank.personas)) {
        const view = buildActorMonitorView(caseFile, personaId);
        for (const p of collect(node)) {
          n++;
          const released: Record<string, FactStage> = {};
          for (const id of presenting(caseFile)) released[id] = "full";
          if (p.factId) released[p.factId] = p.stage ?? "full";
          // A mention alone is expected in legitimate scripts; retain every diagnosis/banned/leak/role event.
          const ev = checkActorText(heard(p.text), view, { released })
            .filter((e) => !e.startsWith(ACTOR_EVENT.SOCIAL_HISTORY_TOPIC));
          if (ev.length) offenders.push(`${personaId}: ${heard(p.text)} -> ${ev.join(",")}`);
        }
      }
      expect(n).toBeGreaterThan(50);
      expect(offenders).toEqual([]);
    });
  }
});
