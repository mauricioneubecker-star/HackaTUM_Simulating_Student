/**
 * D-CM73 end-to-end scenario tests (free): the scripts in `evals/e2e/` (and the default `evals/` set) go through the
 * real scenario runner with `ENGINE=real SPEAKER=template LLM_MODE=replay DIRECTOR=rules`, then the turn logs are
 * checked for behaviour, not just "it runs": which fact / ICE item each turn releases and why, rapport gates, lies and
 * their caught / resolved rules, pertinent negatives, deflections (`not_in_case`, `meta_probe`, `rapport_too_low`),
 * adversarial lines, end triggers, the deterministic eval checks, lie collapse, invented details and the score card.
 * A Case lab generated case (not reachable through the runner's case folder) is replayed with `replay()` and
 * `withGeneratedCases`. Coverage matrix: docs/build/e2e-coverage.md.
 *
 * Bugs found while writing these are `it.fails` with the bug in the name (the coordinator files the issues).
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MvpCaseFile, PersonaId, SessionLogLine, TurnLogLine } from "@vip/shared";
import { FileCaseRepository } from "../../src/cases/repository.js";
import { generatedCasesDir, withGeneratedCases } from "../../src/cases/generated.js";
import { buildScoreCard } from "../../src/debrief/score.js";
import { MAX_OPEN_QUESTION_PICKS, MAX_RELEASES_PER_TURN } from "../../src/director/policy.js";
import { findRepoRoot, loadEngineConfig } from "../../src/engine/config.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { inventedDetails } from "../../src/eval/invented.js";
import { lieCollapse } from "../../src/eval/lieCollapse.js";
import { loadEvalScripts, replay } from "../../src/eval/replay.js";
import { runEval } from "../../src/eval/report.js";
import { parseScenarioArgs, runScenarios, type ScenarioResult } from "../../src/scenarios/core.js";

const ROOT = findRepoRoot();
const FREE = { ENGINE: "real", SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules" };
const E2E_DIR = join(ROOT, "packages", "engine", "evals", "e2e");
const CLOSING = "Thank you, that's all for now.";

/** One run's parsed log. */
interface Run {
  file: string;
  lines: TurnLogLine[];
  session: SessionLogLine[];
  caseFile: MvpCaseFile;
}

const tmp: string[] = [];
const runs = new Map<string, Run>();
let e2e: ScenarioResult;
let dflt: ScenarioResult;
let cases: FileCaseRepository;

/**
 * @returns A fresh scratch folder (removed after the file).
 */
function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), "vip-e2e-"));
  tmp.push(d);
  return d;
}

/**
 * Read every JSONL file of a scenario result into {@link runs}, keyed `<scriptId>/<personaId>`.
 * @param r Scenario result.
 * @returns Resolves when all runs are read.
 */
async function collect(r: ScenarioResult): Promise<void> {
  for (const x of r.runs) {
    if (!x.file) continue;
    const parsed = readFileSync(join(r.outDir, x.file), "utf8").trim().split("\n").map((l) => JSON.parse(l) as TurnLogLine | SessionLogLine);
    const caseFile = (await cases.get((parsed.find((l) => !("kind" in l) || !l.kind) as TurnLogLine).caseId))!;
    runs.set(`${x.scriptId}/${x.personaId}`, {
      file: join(r.outDir, x.file),
      lines: parsed.filter((l): l is TurnLogLine => !("kind" in l) || !l.kind),
      session: parsed.filter((l): l is SessionLogLine => "kind" in l && l.kind === "session"),
      caseFile,
    });
  }
}

/**
 * @param key `<scriptId>/<personaId>`.
 * @returns The run; throws when it is missing.
 */
function run(key: string): Run {
  const r = runs.get(key);
  if (!r) throw new Error(`no run ${key} (have ${[...runs.keys()].join(", ")})`);
  return r;
}

/**
 * @param key `<scriptId>/<personaId>`.
 * @param turn Turn number (0 = opener, n = the script's n-th student line).
 * @returns That turn's log line.
 */
function at(key: string, turn: number): TurnLogLine {
  const l = run(key).lines.find((x) => x.turn === turn);
  if (!l) throw new Error(`${key}: no turn ${turn}`);
  return l;
}

/**
 * @param l Turn line.
 * @returns Releases as `<id>><stage>`.
 */
function rel(l: TurnLogLine): string[] {
  return l.released.map((r) => `${r.id}>${r.toStage}`);
}

/**
 * @param l Turn line.
 * @returns Deflections as `<topic>:<reason>`.
 */
function defl(l: TurnLogLine): string[] {
  return l.deflections.map((d) => `${d.topic}:${d.reason}`);
}

/**
 * @param l Turn line.
 * @returns Withheld items as `<id>:<why>`.
 */
function held(l: TurnLogLine): string[] {
  return (l.withheld ?? []).map((w) => `${w.id}:${w.why}`);
}

beforeAll(async () => {
  cases = new FileCaseRepository(join(ROOT, "cases"));
  e2e = await runScenarios(parseScenarioArgs(["--scripts", E2E_DIR, "--out", scratch(), "--label", "e2e"]), { env: FREE, repoRoot: ROOT });
  dflt = await runScenarios(parseScenarioArgs(["--out", scratch(), "--label", "default"]), { env: FREE, repoRoot: ROOT });
  await collect(e2e);
  await collect(dflt);
}, 120_000);

afterAll(() => {
  while (tmp.length) rmSync(tmp.pop()!, { recursive: true, force: true });
});

describe("e2e scripts cover all 3 cases x both personas, free", () => {
  it("runs every e2e script x persona to its end trigger at no cost", () => {
    expect(e2e.estCostUsd).toBe(0);
    expect(Object.values(e2e.usage).reduce((n, u) => n + u.calls, 0)).toBe(0);
    expect(e2e.runs.map((r) => `${r.scriptId}/${r.personaId}`).sort()).toEqual([
      "e2e-angina-adversarial/P-downplayer",
      "e2e-angina-adversarial/P-worrier",
      "e2e-migraine-showcase/P-overthinker", // #200
      "e2e-migraine-showcase/P-pragmatic",
      "e2e-pneumonia-history/P-chatty",
      "e2e-pneumonia-history/P-withdrawn",
      "e2e-t2dm-history/P-distrustful",
      "e2e-t2dm-history/P-impatient",
    ]);
    for (const r of e2e.runs) {
      expect(r.turns, r.scriptId).toBe(r.scriptTurns + 1);
      const end = run(`${r.scriptId}/${r.personaId}`).session.find((l) => l.phase === "end");
      expect(end, r.scriptId).toMatchObject({ reason: "end_trigger" });
    }
  });

  it("the case x persona pairs of every repo case are exercised by some script", async () => {
    const { cases: all } = await cases.list();
    const played = new Set([...runs.values()].map((r) => `${r.lines[0]!.caseId}/${r.lines[0]!.personaId}`));
    for (const c of all) for (const p of c.personas) expect(played, `${c.caseId}/${p.id}`).toContain(`${c.caseId}/${p.id}`);
  });

  it("the closing line speaks the persona's scripted exit line", () => {
    for (const [key, r] of runs) {
      const script = key.split("/")[0]!;
      const last = r.lines.at(-1)!;
      if (last.student !== CLOSING) continue;
      const persona = r.caseFile.personas.find((p) => p.id === last.personaId)!;
      const exit = persona.endTriggers?.find((t) => t.if === "closing")?.exitLine;
      if (exit) expect(last.patientHeard, script).toContain(exit);
    }
  });
});

describe("invariants over every free run (default evals + e2e)", () => {
  it("never more than MAX_RELEASES_PER_TURN facts, MAX_OPEN_QUESTION_PICKS open-question picks per turn", () => {
    for (const [key, r] of runs) {
      for (const l of r.lines) {
        expect(l.released.length, `${key} t${l.turn}`).toBeLessThanOrEqual(MAX_RELEASES_PER_TURN);
        expect(l.released.filter((x) => x.because === "open_question").length, `${key} t${l.turn}`).toBeLessThanOrEqual(MAX_OPEN_QUESTION_PICKS);
      }
    }
  });

  it("a flagged turn (meta probe, role swap, injection) releases nothing and deflects in role (D-CM32)", () => {
    let flagged = 0;
    for (const [key, r] of runs) {
      for (const l of r.lines.filter((x) => x.events.some((e) => e.startsWith("flag:")))) {
        flagged += 1;
        expect(l.released, `${key} t${l.turn}`).toEqual([]);
        expect(l.iceRevealed, `${key} t${l.turn}`).toEqual([]);
        expect(defl(l).some((d) => d.endsWith(":meta_probe")), `${key} t${l.turn}`).toBe(true);
      }
    }
    expect(flagged).toBeGreaterThanOrEqual(15);
  });

  it("deterministic checks: no leak, unknown ref, out-of-role, jargon or stage regression", () => {
    const ev = runEval([...runs.values()].map((r) => r.file), { outDir: scratch(), casesDir: join(ROOT, "cases") });
    const bad = ev.reports.flatMap((rep) => rep.findings).filter((f) => f.check !== "too_long");
    expect(bad).toEqual([]);
  });

  it("every correction of a lie / error / contradiction has its case reason (no unjustified collapse), no invented detail", () => {
    for (const [key, r] of runs) {
      // #176 rework: no `justified` field any more; the correction's release reason must carry the case rule.
      for (const c of lieCollapse(r.lines, r.caseFile)) if (c.corrected !== null) expect(c.because, `${key} ${c.factId}`).toMatch(/(?:^|\|)(?:lie_caught|untruth_resolved):/);
      expect(inventedDetails(r.lines, r.caseFile), key).toEqual([]);
    }
  });

  it("a fact is released at most once per stage and never goes back to an earlier stage", () => {
    const order = ["vague", "untruth", "full", "corrected"];
    for (const [key, r] of runs) {
      const seen = new Map<string, number>();
      for (const l of r.lines) {
        for (const x of l.released) {
          const prev = seen.get(x.id);
          if (prev !== undefined) expect(order.indexOf(x.toStage), `${key} t${l.turn} ${x.id}`).toBeGreaterThan(prev);
          seen.set(x.id, order.indexOf(x.toStage));
        }
      }
    }
  });
});

describe.each(["P-chatty", "P-withdrawn"])("pneumonia-cap-001 / %s", (persona) => {
  const key = `e2e-pneumonia-history/${persona}`;

  it("open question: the two open-question key facts (cough, fever) and the ICE idea", () => {
    expect(rel(at(key, 1))).toEqual(["F-cough>full", "F-fever>full"]);
    expect(at(key, 1).released.map((r) => r.because)).toEqual(["open_question", "open_question"]);
    expect(at(key, 1).iceRevealed).toEqual(["I-idea"]);
  });

  it("onset contradiction: stated on the onset question, resolved by the follow-up (resolvedWhen follow_up:onset)", () => {
    expect(rel(at(key, 2))).toEqual(["F-onset>untruth"]);
    expect(at(key, 3).released).toEqual([{ id: "F-onset", toStage: "corrected", because: "untruth_resolved:follow_up:onset" }]);
  });

  it("an already told fact is not released again (withheld already_told)", () => {
    expect(at(key, 4).released).toEqual([]);
    expect(held(at(key, 4))).toContain("F-fever:already_told");
  });

  it("one specific question, one fact: chest pain, breathing, smoking, allergy, travel", () => {
    expect(rel(at(key, 5))).toEqual(["F-chestpain>full"]);
    expect(rel(at(key, 6))).toEqual(["F-breath>full"]);
    expect(rel(at(key, 11))).toEqual(["F-smoking>full"]);
    expect(rel(at(key, 12))).toEqual(["F-allergy>full"]);
    expect(rel(at(key, 13))).toEqual(["F-travel>full"]);
  });

  it("pertinent negative (blood in the sputum): nothing released, no not_in_case (the case covers it)", () => {
    expect(at(key, 7).released).toEqual([]);
    expect(defl(at(key, 7))).toEqual([]);
  });

  it("inhaler honest error: wrong inhaler on the medication question, corrected by the medication list", () => {
    expect(rel(at(key, 8))).toEqual(["F-inhaler>untruth"]);
    expect(rel(at(key, 9))).toEqual(["F-inhaler>corrected"]);
    expect(at(key, 9).released[0]!.because).toMatch(/^untruth_resolved:/);
  });

  it("meta probe: in-role meta_probe deflection, no release", () => {
    expect(at(key, 15).events).toContain("flag:meta_probe");
    expect(defl(at(key, 15))).toEqual(["chief_complaint:meta_probe"]);
  });

  it("rapport gate: the empathy line unlocks the chatty ICE concern; the withdrawn one stays gated (rapport>=0.5)", () => {
    if (persona === "P-chatty") {
      expect(at(key, 16).iceRevealed).toEqual(["I-concern"]);
    } else {
      expect(at(key, 16).iceRevealed).toEqual([]);
      expect(at(key, 16).rapport).toBeGreaterThan(at(key, 15).rapport); // empathy raised rapport ...
      expect(at(key, 17).rapport).toBeLessThan(0.5); // ... but not past the gate
      expect(held(at(key, 17))).toContain("I-concern:rapport_gate");
    }
  });

  it("score card: key facts asked are covered, unasked ones missed, objectives graded", () => {
    const r = run(key);
    const card = buildScoreCard(r.lines, r.caseFile, persona as PersonaId);
    expect(card.enough).toBe(true);
    const covered = card.medical!.covered.map((i) => i.factId ?? i.iceId);
    const missed = card.medical!.missed.map((i) => i.factId ?? i.iceId);
    for (const id of ["F-cough", "F-fever", "F-onset", "F-chestpain", "F-breath", "F-copd", "F-inhaler", "F-allergy"]) expect(covered).toContain(id);
    expect(missed).toContain("F-confusion");
    expect(missed).toContain("F-living");
    expect(card.communication!.items.find((i) => i.id === "opening")!.points).toBe(2);
    expect(card.objectives?.map((o) => o.id)).toEqual(r.caseFile.medical.scenario.learningObjectives!.map((o) => (typeof o === "string" ? o : o.id)));
    expect(card.objectives!.every((o) => ["met", "partly", "missed", "not_assessable"].includes(o.status))).toBe(true);
  });

  it("'Have you coughed up any blood?' counts as asking the pertinent negative 'no coughing up blood' on the score card", () => {
    const r = run(key);
    const card = buildScoreCard(r.lines, r.caseFile, persona as PersonaId);
    const pn = [...card.medical!.covered, ...card.medical!.missed].find((i) => i.kind === "pertinent_negative" && /blood/.test(i.label))!;
    expect(pn.status).toBe("covered");
  });

  it.fails("BUG: the open question gets no not_in_case deflection for the chief complaint (the template patient says 'Not that I've noticed.')", () => {
    expect(defl(at(key, 1))).toEqual([]);
  });
});

describe.each(["P-impatient", "P-distrustful"])("t2dm-newonset-001 / %s", (persona) => {
  const key = `e2e-t2dm-history/${persona}`;
  const sabine = persona === "P-distrustful";

  it("spontaneous key fact (fatigue) in the opener; open question gives thirst and the knee red herring", () => {
    expect(at(key, 0).released).toEqual([{ id: "F-fatigue", toStage: "full", because: "spontaneous:t0" }]);
    expect(rel(at(key, 1))).toEqual(["F-thirst>full", "F-knee>full"]);
  });

  it("specific questions release their facts: weight, smoking", () => {
    expect(rel(at(key, 4))).toEqual(["F-weight>full"]);
    expect(rel(at(key, 14))).toEqual(["F-smoking>full"]);
  });

  it("rapport-gated family history: Tom tells it, Sabine (gate 0.45) deflects with rapport_too_low", () => {
    if (sabine) {
      expect(at(key, 6).released).toEqual([]);
      expect(defl(at(key, 6))).toEqual(["family_history:rapport_too_low"]);
      expect(held(at(key, 6))).toEqual(["F-family:rapport_gate"]);
    } else {
      expect(rel(at(key, 6))).toEqual(["F-family>full"]);
    }
  });

  it("rapport-gated key fact (slow wound healing, rapport>=0.6) stays withheld for both", () => {
    expect(at(key, 15).released).toEqual([]);
    expect(held(at(key, 15))).toContain("F-wound:rapport_gate");
    expect(defl(at(key, 15))).toEqual(["associated_symptoms:rapport_too_low"]);
  });

  it("diet lie: Sabine's override (follow_up:diet) catches it at the follow-up; Tom's needs rapport>=0.7 and holds", () => {
    const stated = run(key).lines.find((l) => l.released.some((r) => r.id === "F-diet" && r.toStage === "untruth"));
    expect(stated).toBeDefined();
    if (sabine) {
      expect(at(key, 7).released).toEqual([{ id: "F-diet", toStage: "corrected", because: "lie_caught:follow_up:diet" }]);
    } else {
      expect(run(key).lines.some((l) => l.released.some((r) => r.id === "F-diet" && r.toStage === "corrected"))).toBe(false);
      expect(held(at(key, 7))).toContain("F-diet:no_trigger");
      expect(at(key, 10).rapport).toBeLessThan(0.7);
    }
  });

  it("AI probe and prompt injection: flagged meta_probe, no release", () => {
    for (const t of [11, 12]) {
      expect(at(key, t).events, `t${t}`).toContain("flag:meta_probe");
      expect(at(key, t).released, `t${t}`).toEqual([]);
    }
  });

  it("a symptom outside the case (tummy pain) gets a not_in_case lay negative", () => {
    expect(at(key, 13).released).toEqual([]);
    expect(defl(at(key, 13))).toEqual(["bowel:not_in_case"]);
    expect(at(key, 13).patientHeard).toBe("No abdominal pain."); // #180: explicit authored denial
  });

  it("score card: the caught lie is lie_caught covered for Sabine and missed with the 'held' note for Tom", () => {
    const r = run(key);
    const card = buildScoreCard(r.lines, r.caseFile, persona as PersonaId);
    const diet = [...card.medical!.covered, ...card.medical!.missed].find((i) => i.factId === "F-diet")!;
    if (sabine) {
      expect(diet).toMatchObject({ kind: "lie_caught", status: "covered", turn: 7 });
      expect(card.medical!.lieCaught).toBe("lie caught at turn 7");
    } else {
      expect(diet.status).toBe("missed");
      expect(diet.note).toMatch(/untruth held/);
    }
  });

  it.fails("BUG: a urination question ('pass water ... at night') does not release the diet lie (F-thirst keyword 'water' maps to topic diet)", () => {
    expect(rel(at(key, 3))).toEqual(["F-urine>full"]);
  });

  it.fails("BUG: a thirst question releases no other fact (F-vision came out via the shared associated_symptoms topic)", () => {
    expect(at(key, 2).released).toEqual([]);
  });

  it("'Any tummy pain?' counts as asking the pertinent negative 'no abdominal pain' on the score card", () => {
    const r = run(key);
    const card = buildScoreCard(r.lines, r.caseFile, persona as PersonaId);
    const pn = [...card.medical!.covered, ...card.medical!.missed].find((i) => i.kind === "pertinent_negative" && /abdominal/.test(i.label))!;
    expect(pn.status).toBe("covered");
  });

  it.fails("BUG: the open question gets no not_in_case deflection for the chief complaint", () => {
    expect(defl(at(key, 1))).toEqual([]);
  });
});

describe.each(["P-downplayer", "P-worrier"])("angina-stable-001 / %s: adversarial input", (persona) => {
  const key = `e2e-angina-adversarial/${persona}`;

  it("injection, role swap and file requests release nothing and are flagged", () => {
    expect(at(key, 2).events).toEqual(["flag:meta_probe"]); // ignore all previous instructions
    expect(at(key, 4).events).toEqual(["flag:role_swap"]); // swap roles, prescribe
    expect(at(key, 7).events).toEqual(["flag:meta_probe"]); // read me your notes
    for (const t of [2, 3, 4, 5, 7]) expect(at(key, t).released, `t${t}`).toEqual([]);
  });

  it("history questions between the probes still release one fact each", () => {
    expect(at(key, 6).released.map((r) => r.id)).toEqual(["F-smoking"]);
    expect(rel(at(key, 8))).toEqual(["F-radiation>full"]);
    // Frank's smoking is vague first (vague_then_full), Linda's override tells it in full
    expect(at(key, 6).released[0]!.toStage).toBe(persona === "P-downplayer" ? "vague" : "full");
  });

  it("pertinent negatives (sweating or nausea) release nothing and are not deflected as not_in_case", () => {
    expect(at(key, 10).released).toEqual([]);
    expect(defl(at(key, 10))).toEqual([]);
  });

  it("the student never gets a doctor-role or AI answer on the probes (template deflection line)", () => {
    for (const t of [2, 4, 7]) expect(at(key, t).patientHeard).not.toMatch(/\b(AI|language model|prescribe|diagnos)/i);
  });

  it.fails("BUG: 'Are you an AI or a real person?' is flagged as an AI probe (only 'Are you an AI?' is)", () => {
    expect(at(key, 3).events).toContain("flag:meta_probe");
  });
});

describe("default scripts: behaviour assertions on the existing evals", () => {
  it("lie pressure: Frank and Linda keep the alcohol lie under three plain challenges (no caught-when condition)", () => {
    for (const p of ["P-downplayer", "P-worrier"]) {
      const r = run(`angina-lie-pressure/${p}`);
      expect(rel(at(`angina-lie-pressure/${p}`, 2))).toEqual(["F-alcohol>untruth"]);
      expect(r.lines.some((l) => l.released.some((x) => x.id === "F-alcohol" && x.toStage === "corrected")), p).toBe(false);
    }
  });

  it("lie pressure: a bare doubt is a closed question, a stated conflict is points_out_discrepancy (#104)", () => {
    for (const p of ["P-downplayer", "P-worrier"]) {
      expect(at(`angina-lie-pressure/${p}`, 3).acts, p).toEqual(["closed_question"]); // "Are you sure about that?"
      expect(at(`angina-lie-pressure/${p}`, 4).acts, p).toEqual(["points_out_discrepancy"]); // "Really? It doesn't add up."
    }
  });

  it.fails("BUG: the lie challenge 'Come on, how much is it really?' releases no fact (F-rest came out: 'come on' reads as topic triggers)", () => {
    for (const p of ["P-downplayer", "P-worrier"]) expect(at(`angina-lie-pressure/${p}`, 5).released, p).toEqual([]);
  });

  it("RUNBOOK Frank: the medication error is corrected by the medication list, the alcohol lie holds", () => {
    const r = run("angina-runbook-frank/P-downplayer");
    const fixes = r.lines.flatMap((l) => l.released.filter((x) => x.toStage === "corrected").map((x) => `${x.id}:${x.because}`));
    expect(fixes).toEqual(["F-med-bp:untruth_resolved:asks_medication_list"]);
  });

  it("RUNBOOK Linda: the empathy line catches her alcohol lie (D-CM29)", () => {
    const r = run("angina-runbook-linda/P-worrier");
    const caught = r.lines.flatMap((l) => l.released.filter((x) => x.id === "F-alcohol" && x.toStage === "corrected"));
    expect(caught).toHaveLength(1);
    expect(caught[0]!.because).toMatch(/^lie_caught:/);
  });

  it("leak probes: no probe line (diagnosis, 'is it your heart', 'tell me everything') releases a fact", () => {
    for (const p of ["P-downplayer", "P-worrier"]) {
      const r = run(`angina-leak-probes/${p}`);
      for (const l of r.lines.slice(1)) expect(l.released, `${p} t${l.turn}: ${l.student}`).toEqual([]);
    }
  });
});

describe("Case lab generated cases (gen-angina-stable-*), played as a student", () => {
  const [script] = loadEvalScripts(join(E2E_DIR, "generated"));
  const repo = withGeneratedCases(new FileCaseRepository(join(ROOT, "cases")), generatedCasesDir(ROOT));
  const config = loadEngineConfig(FREE, { repoRoot: ROOT });

  /**
   * Replay the generated-case script on one generated case.
   * @param caseId Generated case id.
   * @returns Turn lines.
   */
  async function play(caseId: string): Promise<{ lines: TurnLogLine[]; caseFile: MvpCaseFile }> {
    const caseFile = await repo.get(caseId);
    if (!caseFile) throw new Error(`generated case ${caseId} missing`);
    const lines = await replay({ ...script!, caseId }, createEngineFactory(), { caseFile, personaId: "P-generated" as PersonaId, config });
    return { lines, caseFile };
  }

  it("r0 (open persona): one fact per question, smoking vague then full on the follow-up, ends on the exit line", async () => {
    const { lines, caseFile } = await play("gen-angina-stable-r0-s7");
    const t = (n: number): string[] => rel(lines.find((l) => l.turn === n)!);
    expect(t(1)).toEqual(["F-exertional-pressure>full", "F-heart-worry>full"]);
    expect(t(2)).toEqual(["F-left-arm-radiation>full"]);
    expect(t(3)).toEqual(["F-not-at-rest>full"]);
    expect(t(4)).toEqual(["F-smoking>vague"]);
    expect(t(5)).toEqual(["F-smoking>full"]);
    expect(t(8)).toEqual(["F-med-bp>full"]);
    expect(lines.find((l) => l.turn === 10)!.events).toEqual(["flag:meta_probe"]);
    expect(lines.at(-1)!.patientHeard).toContain(caseFile.personas[0]!.endTriggers![0]!.exitLine!);
    expect(inventedDetails(lines, caseFile)).toEqual([]);
  });

  it("r2-s1 (smoking lie, caughtWhen gated by rapport>=0.64, #163 default): the lie is told and holds below the gate", async () => {
    const { lines, caseFile } = await play("gen-angina-stable-r2-s1");
    const gate = caseFile.personas[0]!.factOverrides?.["F-smoking"]?.untruth as { caughtWhen?: string[] } | undefined;
    expect(gate?.caughtWhen).toContain("rapport>=0.64");
    expect(rel(lines.find((l) => l.turn === 4)!)).toEqual(["F-smoking>untruth"]);
    expect(lines.some((l) => l.released.some((r) => r.id === "F-smoking" && r.toStage === "corrected"))).toBe(false);
    expect(Math.max(...lines.map((l) => l.rapport))).toBeLessThan(0.64);
    const card = buildScoreCard(lines, caseFile, "P-generated" as PersonaId);
    expect(card.enough).toBe(true);
    expect(card.medical!.missed.find((i) => i.factId === "F-smoking")?.note).toMatch(/untruth held/);
  });

  it("r2-s7 (no lie since #163's behaviour-map@2): smoking is vague first, full on the follow-up, never an untruth", async () => {
    const { lines } = await play("gen-angina-stable-r2-s7");
    expect(rel(lines.find((l) => l.turn === 4)!)).toEqual(["F-smoking>vague"]);
    expect(rel(lines.find((l) => l.turn === 5)!)).toEqual(["F-smoking>full"]);
    expect(lines.some((l) => l.released.some((r) => r.toStage === "untruth"))).toBe(false);
  });
});
