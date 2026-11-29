/**
 * T-CM2 S1.1a: Zod shape + CONTRACTS §1 semantic rules. Broken fixtures are deep copies of the real t2dm case,
 * each mutated for exactly one rule. Case ids used: facts F-weight (key, specific_question), F-diet (lie),
 * F-knee (red_herring, open_question), F-exercise (background, specific_question); persona P-impatient (guarded).
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FileCaseRepository, normalStudy, toCaseSummary, validateCase } from "../../src/index.js";

const CASES_DIR = resolve(import.meta.dirname, "../../../../cases");
const FILES = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"];

/** Loose JSON view for mutating fixtures. */
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Read a real case as a mutable plain object.
 * @param name File base name.
 * @returns Fresh parsed copy.
 */
function load(name = "t2dm-newonset-001"): J {
  return JSON.parse(readFileSync(join(CASES_DIR, `${name}.case.json`), "utf8"));
}

/**
 * Validate a mutated copy of the t2dm case.
 * @param mutate Mutation applied to the copy.
 * @returns Validation result.
 */
function broken(mutate: (c: J) => void) {
  const c = load();
  mutate(c);
  return validateCase(c);
}

/**
 * Find a fact by id.
 * @param c Case.
 * @param id Fact id.
 * @returns The fact object.
 */
const fact = (c: J, id: string): J => c.medical.facts.find((f: J) => f.id === id);

/**
 * Assert a result is invalid with exactly the given rule ids (each once or more) and nothing else.
 * @param r Result.
 * @param rules Expected distinct rule ids.
 * @returns The errors.
 */
function expectRules(r: ReturnType<typeof validateCase>, rules: string[]) {
  expect(r.ok).toBe(false);
  if (r.ok) throw new Error("unreachable");
  expect([...new Set(r.errors.map((e) => e.rule))].sort()).toEqual(rules.sort());
  for (const e of r.errors) {
    expect(e.path).not.toBe("");
    expect(e.message).not.toBe("");
  }
  return r.errors;
}

describe("Lie.fillerTell (#213, CONTRACTS §1 0.3.8)", () => {
  it("is optional and boolean: absent and true are valid, a non-boolean is a shape error", () => {
    expect(broken(() => {}).ok).toBe(true);
    expect(broken((c) => (fact(c, "F-diet").untruth.fillerTell = true)).ok).toBe(true);
    const r = broken((c) => (fact(c, "F-diet").untruth.fillerTell = "yes"));
    expect(r.ok).toBe(false);
  });

  it("the migraine case opts in for Nina only", () => {
    const c = load("migraine-noaura-001");
    expect(validateCase(c).ok).toBe(true);
    const tells = c.personas.filter((p: J) => p.factOverrides?.["F-analgesics"]?.untruth?.fillerTell === true).map((p: J) => p.id);
    expect(tells).toEqual(["P-overthinker"]);
  });
});

describe("validateCase: real cases", () => {
  for (const name of FILES) {
    it(`${name} has 0 errors`, () => {
      const r = validateCase(load(name));
      expect(r.ok).toBe(true);
    });
  }

  it("keeps Level-2 and unknown keys (forward compatibility)", () => {
    const c = load();
    c.futureField = { a: 1 };
    c.medical.facts[0].socrates = { site: "x" };
    const r = validateCase(c);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect((r.caseFile as J).futureField).toEqual({ a: 1 });
      expect((r.caseFile.medical.facts[0] as J).socrates).toEqual({ site: "x" });
    }
  });

  it("does not mutate its input", () => {
    const c = load();
    const copy = JSON.stringify(c);
    validateCase(c);
    expect(JSON.stringify(c)).toBe(copy);
  });

  it("returns a shape error for non-objects instead of throwing", () => {
    expectRules(validateCase(null), ["shape"]);
    expectRules(validateCase("x"), ["shape"]);
  });
});

describe("validateCase: shape", () => {
  it("missing required field", () => {
    const errors = expectRules(broken((c) => delete fact(c, "F-weight").truth), ["shape"]);
    expect(errors[0]?.path).toBe("medical.facts[3].truth");
  });
  it("unknown trigger / topic", () => {
    expectRules(broken((c) => (fact(c, "F-weight").triggers = ["specific_question:weigth"])), ["shape"]);
    expectRules(broken((c) => (fact(c, "F-weight").triggers = ["whenever"])), ["shape"]);
  });
  it("rapport threshold outside [0,1]", () => {
    expectRules(broken((c) => (fact(c, "F-wound").triggers = ["specific_question:associated_symptoms", "rapport>=1.5"])), ["shape"]);
    expectRules(broken((c) => (c.personas[0].ice[1].unlock = ["rapport>=abc"])), ["shape"]);
  });
  it("rapportStart outside [0,1]", () => {
    expectRules(broken((c) => (c.personas[0].personality.behaviour.rapportStart = 1.2)), ["shape"]);
  });
  it("id prefix", () => {
    expectRules(broken((c) => (c.medical.exam[0].id = "foot")), ["shape"]);
    expectRules(broken((c) => (c.personas[0].id = "impatient")), ["shape"]);
  });
  it("fact / ICE ids must have the guard's SAFE_ID shape (review of ec29873, LOW 7)", () => {
    for (const bad of ["F-pain:full", `F-${"x".repeat(41)}`, "F-", "F-a b"]) {
      const r = broken((c) => (c.medical.facts[0].id = bad));
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.errors.some((e) => e.rule === "shape" && e.path === "medical.facts[0].id"), bad).toBe(true);
    }
    const ice = broken((c) => (c.personas[0].ice[0].id = "I-<img>"));
    expect(ice.ok).toBe(false);
    if (!ice.ok) expect(ice.errors.some((e) => e.rule === "shape" && e.path === "personas[0].ice[0].id")).toBe(true);
  });
  it("empty personas", () => {
    expectRules(broken((c) => (c.personas = [])), ["shape"]);
  });
  it("untruth without stated", () => {
    expectRules(broken((c) => delete fact(c, "F-diet").untruth.stated), ["shape"]);
  });
  it("innerMonologue and examplePhrases are type-checked", () => {
    expectRules(broken((c) => (c.personas[0].innerMonologue = 3)), ["shape"]);
    expectRules(broken((c) => (c.personas[0].personality.rules.examplePhrases = "x")), ["shape"]);
  });
});

describe("validateCase: semantic rules (errors)", () => {
  it("R1 duplicate id across facts / exam / conditions", () => {
    const errors = expectRules(broken((c) => (c.medical.exam[0].id = "X-bp")), ["R1"]);
    expect(errors).toHaveLength(1);
    // F-meds: cited by no objective and no override, so the rename breaks only R1 (#140: renaming a cited fact is R13 too).
    expectRules(broken((c) => (fact(c, "F-meds").id = "F-fatigue")), ["R1"]);
    expectRules(broken((c) => (c.medical.facts[1].id = "F-fatigue")), ["R1", "R13"]);
    expectRules(broken((c) => (c.medical.conditions[1].id = "D-1")), ["R1"]);
  });
  it("R1 duplicate ICE id within a persona, but the same id in two personas is fine", () => {
    expectRules(broken((c) => (c.personas[0].ice[1].id = c.personas[0].ice[0].id)), ["R1"]);
    expect(validateCase(load()).ok).toBe(true); // both real personas use I-idea / I-concern / I-expect
  });
  it("R1 duplicate persona id", () => {
    expectRules(broken((c) => (c.personas[1].id = c.personas[0].id)), ["R1"]);
  });
  it("R2 override key is no fact", () => {
    expectRules(broken((c) => (c.personas[1].factOverrides["F-nope"] = { lay: "x" })), ["R2"]);
  });
  it("R2 fact.condition and exam.painFact must resolve", () => {
    expectRules(broken((c) => (fact(c, "F-weight").condition = "D-9")), ["R2"]);
    expectRules(broken((c) => (c.medical.exam[0].painFact = "F-nope")), ["R2"]);
    expect(broken((c) => { fact(c, "F-weight").condition = "D-1"; c.medical.exam[0].painFact = "F-wound"; }).ok).toBe(true);
  });
  it("R2 exam trigger and caughtWhen must name existing exam findings", () => {
    expectRules(broken((c) => (fact(c, "F-weight").triggers = ["specific_question:weight", "exam:X-nope"])), ["R2"]);
    expectRules(broken((c) => fact(c, "F-diet").untruth.caughtWhen.push("exam:X-nope")), ["R2"]);
    expect(broken((c) => fact(c, "F-weight").triggers.push("exam:X-foot")).ok).toBe(true);
  });
  it("R3 exactly one presenting / symptom_only condition", () => {
    expectRules(broken((c) => (c.medical.conditions[1].role = "presenting")), ["R3"]);
    expectRules(broken((c) => (c.medical.conditions[0].role = "comorbidity")), ["R3"]);
  });
  it("R4 vague_then_full needs vague (base fact)", () => {
    const errors = expectRules(broken((c) => (fact(c, "F-weight").reveal = "vague_then_full")), ["R4"]);
    expect(errors[0]?.path).toBe("medical.facts[3].vague");
    expect(broken((c) => { fact(c, "F-weight").reveal = "vague_then_full"; fact(c, "F-weight").vague = "A bit."; }).ok).toBe(true);
  });
  it("R4 after a persona override", () => {
    expectRules(broken((c) => (c.personas[1].factOverrides["F-diet"].reveal = "vague_then_full")), ["R4"]);
    expect(broken((c) => Object.assign(c.personas[1].factOverrides["F-diet"], { reveal: "vague_then_full", vague: "Normal." })).ok).toBe(true);
  });
  it("R5 persona must fit constraints", () => {
    expectRules(broken((c) => (c.personas[0].person.age = 70)), ["R5"]);
    expectRules(broken((c) => (c.personas[0].person.sex = "intersex")), ["R5"]);
  });
  it("R6 OCEAN T-scores 20-80 when present", () => {
    const ocean = { O: 50, C: 50, E: 50, A: 50, N: 90 };
    expectRules(broken((c) => (c.personas[0].personality.ocean = ocean)), ["R6"]);
    expect(broken((c) => (c.personas[0].personality.ocean = { ...ocean, N: 80 })).ok).toBe(true);
  });
  it("R8 teaching point (key) needing a question has no topic trigger", () => {
    const errors = expectRules(broken((c) => delete fact(c, "F-weight").triggers), ["R8"]);
    expect(errors).toHaveLength(1); // persona-independent: reported once, not per persona
  });
  it("R8 follow_up counts as topic trigger; spontaneous / open_question need none", () => {
    expect(broken((c) => (fact(c, "F-weight").triggers = ["follow_up:weight"])).ok).toBe(true);
    expect(broken((c) => { fact(c, "F-weight").reveal = "open_question"; delete fact(c, "F-weight").triggers; }).ok).toBe(true);
  });
  it("R8 untruth and rapport-gated facts are teaching points even when not key", () => {
    expectRules(broken((c) => delete fact(c, "F-diet").triggers), ["R8"]); // lie, specific_question
    expectRules(broken((c) => (fact(c, "F-exercise").triggers = ["rapport>=0.5"])), ["R8"]); // rapport trigger, no topic
  });
  it("R8-reveal teaching point without reveal", () => {
    expectRules(broken((c) => delete fact(c, "F-weight").reveal), ["R8-reveal"]);
  });
  it("R8 is checked after persona factOverrides", () => {
    const errors = expectRules(broken((c) => (c.personas[1].factOverrides["F-diet"] = { triggers: ["rapport>=0.4"] })), ["R8"]);
    expect(errors[0]?.message).toContain("P-distrustful");
    // an override that adds the topic trigger fixes a base fact that would fail alone
    expect(broken((c) => { delete fact(c, "F-weight").triggers; c.personas.forEach((p: J) => (p.factOverrides = { ...p.factOverrides, "F-weight": { triggers: ["specific_question:weight"] } })); }).ok).toBe(true);
  });
});

describe("validateCase: diagnostics for orders (OD-10 #77, CONTRACTS §1 0.3.0)", () => {
  const xray = { modality: "xray", report: "Test film, nothing to see.", impression: "Normal test film." };
  it("accepts labsPanel and report-only imaging and keeps them", () => {
    const mri = { modality: "mri", report: "Test scan." };
    const r = broken((c) => {
      c.medical.diagnostics.labsPanel = "Test panel";
      c.medical.diagnostics.imaging = [xray, mri];
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.caseFile.medical.diagnostics.labsPanel).toBe("Test panel");
      expect(r.caseFile.medical.diagnostics.imaging).toEqual([xray, mri]);
    }
  });
  it("shape: modality must be xray or mri, report a string", () => {
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...xray, modality: "ct" }])), ["shape"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.imaging[0].modality");
    expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ modality: "xray" }])), ["shape"]);
    expectRules(broken((c) => (c.medical.diagnostics.labsPanel = 3)), ["shape"]);
  });
  it("R10 at most one imaging entry per modality", () => {
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [xray, { ...xray, report: "Second film." }])), ["R10"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.path).toBe("medical.diagnostics.imaging[1].modality");
    expect(errors[0]?.message).toContain("xray");
  });
  it("R10 (#132): one entry per (modality, region), no region is one slot of its own", () => {
    const chest = { ...xray, region: "chest" };
    const knee = { ...xray, region: "knee" };
    expect(broken((c) => (c.medical.diagnostics.imaging = [chest, xray, knee, { modality: "mri", region: "chest", report: "Test scan." }])).ok).toBe(true);
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [chest, knee, { ...chest, report: "Second chest film." }])), ["R10"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.path).toBe("medical.diagnostics.imaging[2].modality");
    expect(errors[0]?.message).toContain("xray");
    expect(errors[0]?.message).toContain("chest");
    expectRules(broken((c) => (c.medical.diagnostics.imaging = [chest, xray, { ...xray, report: "Second catch-all." }])), ["R10"]);
  });
  it("shape (#132): an unknown imaging region is rejected", () => {
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...xray, region: "elbow" }])), ["shape"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.imaging[0].region");
  });
});

describe("validateCase: imageBankId (#133, R12)", () => {
  const chestNormal = normalStudy("xray", "chest");
  if (!chestNormal) throw new Error("the image bank has no normal chest X-ray");
  const chest = { modality: "xray", region: "chest", report: chestNormal.report, impression: chestNormal.impression, imageBankId: chestNormal.id };
  const path = "medical.diagnostics.imaging[0].imageBankId";

  it("accepts an id of the bank whose modality and region match the entry", () => {
    const r = broken((c) => (c.medical.diagnostics.imaging = [chest]));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.caseFile.medical.diagnostics.imaging?.[0]?.imageBankId).toBe(chestNormal.id);
  });
  it("R12 an id the bank does not know", () => {
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...chest, imageBankId: "ib-00000000" }])), ["R12"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.path).toBe(path);
    expect(errors[0]?.message).toContain("ib-00000000");
  });
  it("R12 the image is of another region or another modality than the entry", () => {
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...chest, region: "knee" }])), ["R12"]);
    expect(errors[0]?.path).toBe(path);
    expect(errors[0]?.message).toContain("chest");
    expect(errors[0]?.message).toContain("knee");
    expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...chest, modality: "mri" }])), ["R12"]);
  });
  it("R12 an entry without a region cannot carry an image", () => {
    const errors = expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ modality: "xray", report: "Test film.", imageBankId: chestNormal.id }])), ["R12"]);
    expect(errors[0]?.message).toContain("without a region");
  });
  it("R12 the entry's report or impression is not the one written from the image (a normal film next to an abnormal report)", () => {
    const report = expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...chest, report: "Consolidation in the left lower zone." }])), ["R12"]);
    expect(report).toHaveLength(1);
    expect(report[0]?.path).toBe(path);
    expect(report[0]?.message).toContain("report");
    expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ ...chest, impression: "Consolidation, left lower zone." }])), ["R12"]);
    expectRules(broken((c) => (c.medical.diagnostics.imaging = [{ modality: "xray", region: "chest", report: chestNormal.report, imageBankId: chestNormal.id }])), ["R12"]);
  });
});

describe("validateCase: order indications (#132, R11)", () => {
  const chest = { modality: "xray", region: "chest", report: "Test chest film." };
  const catchAll = { modality: "xray", report: "Test film of any other part." };
  /**
   * The base case with test-only imaging and indications.
   * @param indications The indications list.
   * @param imaging The imaging entries (default: a chest X-ray and a region-less X-ray).
   * @returns The validation result.
   */
  const withIndications = (indications: unknown, imaging: unknown[] = [chest, catchAll]) =>
    broken((c) => {
      c.medical.diagnostics.imaging = imaging;
      c.medical.diagnostics.indications = indications;
    });

  it("accepts a list and keeps it; an empty list and no list are fine", () => {
    const list = [
      { method: "labs", level: "must" },
      { method: "ecg", level: "plausible" },
      { method: "xray", region: "chest", level: "must" },
      { method: "mri", region: "knee", level: "plausible" },
    ];
    const r = withIndications(list);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.caseFile.medical.diagnostics.indications).toEqual(list);
    expect(withIndications([]).ok).toBe(true);
    expect(broken((c) => delete c.medical.diagnostics.indications).ok).toBe(true);
  });
  it("shape: method, region and level come from their lists", () => {
    expectRules(withIndications([{ method: "ct", level: "must" }]), ["shape"]);
    expectRules(withIndications([{ method: "labs", level: "nice" }]), ["shape"]);
    expectRules(withIndications([{ method: "labs" }]), ["shape"]);
    const errors = expectRules(withIndications([{ method: "xray", region: "elbow", level: "plausible" }]), ["shape"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.indications[0].region");
  });
  it("R11 a region on labs / ecg", () => {
    const errors = expectRules(withIndications([{ method: "labs", region: "chest", level: "must" }]), ["R11"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.indications[0].region");
    expectRules(withIndications([{ method: "ecg", region: "chest", level: "plausible" }]), ["R11"]);
  });
  it("R11 xray / mri without a region", () => {
    const errors = expectRules(withIndications([{ method: "xray", level: "plausible" }]), ["R11"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.indications[0].region");
    expectRules(withIndications([{ method: "mri", level: "plausible" }]), ["R11"]);
  });
  it("R11 duplicate (method, region)", () => {
    const errors = expectRules(withIndications([{ method: "labs", level: "must" }, { method: "ecg", level: "must" }, { method: "labs", level: "plausible" }]), ["R11"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.path).toBe("medical.diagnostics.indications[2]");
    expectRules(withIndications([{ method: "xray", region: "chest", level: "must" }, { method: "xray", region: "chest", level: "plausible" }]), ["R11"]);
    // same method, another region: no duplicate
    expect(withIndications([{ method: "xray", region: "chest", level: "must" }, { method: "xray", region: "knee", level: "plausible" }]).ok).toBe(true);
  });
  it("R11 a must imaging indication needs the case's own entry for that region, the catch-all is not enough", () => {
    const errors = expectRules(withIndications([{ method: "xray", region: "knee", level: "must" }]), ["R11"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.indications[0]");
    expect(errors[0]?.message).toContain("knee");
    expectRules(withIndications([{ method: "mri", region: "chest", level: "must" }]), ["R11"]); // right region, wrong modality
    // plausible needs no entry; must with the entry is fine
    expect(withIndications([{ method: "xray", region: "knee", level: "plausible" }]).ok).toBe(true);
    expect(withIndications([{ method: "xray", region: "chest", level: "must" }]).ok).toBe(true);
  });
  it("R11 a must labs / ecg indication needs the case's result for it", () => {
    const noEcg = (level: string) =>
      broken((c) => {
        delete c.medical.diagnostics.ecg;
        c.medical.diagnostics.indications = [{ method: "ecg", level }];
      });
    const errors = expectRules(noEcg("must"), ["R11"]);
    expect(errors[0]?.path).toBe("medical.diagnostics.indications[0]");
    expect(errors[0]?.message).toContain("ecg");
    expect(noEcg("plausible").ok).toBe(true);
    const noLabs = broken((c) => {
      c.medical.diagnostics.labs = [];
      c.medical.diagnostics.indications = [{ method: "labs", level: "must" }];
    });
    expectRules(noLabs, ["R11"]);
  });
});

describe("validateCase: body (T-LM1 #47, CONTRACTS §1 0.2.7)", () => {
  it("accepts an optional body on a fact and keeps it", () => {
    const body = { region: "abdomen", felt: "I've lost weight" };
    const r = broken((c) => (fact(c, "F-weight").body = body));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.caseFile.medical.facts.find((f) => f.id === "F-weight")?.body).toEqual(body);
  });
  it("shape: region must be one of BODY_REGIONS, felt a non-blank string", () => {
    const errors = expectRules(broken((c) => (fact(c, "F-weight").body = { region: "foot", felt: "x" })), ["shape"]);
    expect(errors[0]?.path).toBe("medical.facts[3].body.region");
    expectRules(broken((c) => (fact(c, "F-weight").body = { region: "abdomen", felt: "" })), ["shape"]);
    expectRules(broken((c) => (fact(c, "F-weight").body = { region: "abdomen", felt: "   " })), ["shape"]);
    expectRules(broken((c) => (fact(c, "F-weight").body = { region: "abdomen" })), ["shape"]);
    expectRules(broken((c) => (fact(c, "F-weight").body = "abdomen")), ["shape"]);
  });
  it("R9 felt is at most 80 characters", () => {
    const errors = expectRules(broken((c) => (fact(c, "F-weight").body = { region: "abdomen", felt: "x".repeat(81) })), ["R9"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.path).toBe("medical.facts[3].body.felt");
    expect(errors[0]?.message).toContain("F-weight");
    expect(broken((c) => (fact(c, "F-weight").body = { region: "abdomen", felt: "x".repeat(80) })).ok).toBe(true);
  });
  it("R9 no persona overrides lay on a fact that has a body (the figure would show wording that persona never said)", () => {
    const withBody = (c: J): void => {
      fact(c, "F-weight").body = { region: "abdomen", felt: "I've lost weight" };
    };
    const errors = expectRules(
      broken((c) => {
        withBody(c);
        c.personas[1].factOverrides = { ...c.personas[1].factOverrides, "F-weight": { lay: "My trousers are loose." } };
      }),
      ["R9"],
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]?.path).toBe("personas[1].factOverrides.F-weight.lay");
    expect(errors[0]?.message).toContain("F-weight");
    // other override fields on a fact with a body, and a lay override on a fact without one, stay valid
    expect(broken((c) => { withBody(c); c.personas[1].factOverrides = { ...c.personas[1].factOverrides, "F-weight": { vague: "A bit, maybe." } }; }).ok).toBe(true);
    expect(broken((c) => (c.personas[1].factOverrides = { ...c.personas[1].factOverrides, "F-weight": { lay: "My trousers are loose." } })).ok).toBe(true);
  });
});

describe("validateCase: learning objectives (#140, R13 / W7, CONTRACTS §1 0.3.5)", () => {
  /**
   * A structured objective for the t2dm case.
   * @param over Fields to override.
   * @returns The objective.
   */
  const obj = (over: J = {}): J => ({ id: "obj-x", text: "screen for complications", kind: "history", evidence: { facts: ["F-vision"] }, ...over });

  it("#140 both forms parse: plain strings and structured objectives, mixed, and are kept as they are", () => {
    const r = broken((c) => (c.medical.scenario.learningObjectives = ["explore the diet", obj({ cites: ["G-1"] }), obj({ id: "obj-r", kind: "reasoning", evidence: {} })]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const los = r.caseFile.medical.scenario.learningObjectives!;
    expect(los[0]).toBe("explore the diet");
    expect(los[1]).toMatchObject({ id: "obj-x", kind: "history", evidence: { facts: ["F-vision"] }, cites: ["G-1"] });
  });
  it("#140 every evidence kind resolves: facts, ICE, exact negatives, comm criteria", () => {
    const evidence = { facts: ["F-thirst"], ice: ["I-concern"], negatives: ["no tingling in feet"], comm: ["emotional_cues"] };
    expect(broken((c) => (c.medical.scenario.learningObjectives = [obj({ kind: "communication", evidence })])).ok).toBe(true);
  });
  it("#140 shape: id must be obj-<word>, kind from the list, comm a known criterion, text non-blank", () => {
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ id: "socrates" })])), ["shape"]);
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ kind: "exam" })])), ["shape"]);
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ evidence: { comm: ["empathy"] } })])), ["shape"]);
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ text: "  " })])), ["shape"]);
  });
  it("#140 R13 duplicate ids, also against the obj-<n> id of a plain string", () => {
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj(), obj()])), ["R13"]);
    const errors = expectRules(broken((c) => (c.medical.scenario.learningObjectives = ["plain", obj({ id: "obj-1" })])), ["R13"]);
    expect(errors[0]!.message).toMatch(/obj-1 is used twice/);
  });
  it("#140 R13 dangling evidence ids: fact, ICE, negative (not an exact entry)", () => {
    const e1 = expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ evidence: { facts: ["F-nope"] } })])), ["R13"]);
    expect(e1[0]!.path).toBe("medical.scenario.learningObjectives[0].evidence.facts[0]");
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ evidence: { ice: ["I-nope"] } })])), ["R13"]);
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ evidence: { negatives: ["no tingling"] } })])), ["R13"]);
  });
  it("#140 R13 a cited red-herring fact is an error", () => {
    const e = expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ evidence: { facts: ["F-knee"] } })])), ["R13"]);
    expect(e[0]!.message).toMatch(/red herring/);
  });
  it("#140 R13 a history or communication objective needs evidence; a reasoning one may have none", () => {
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ evidence: {} })])), ["R13"]);
    expectRules(broken((c) => (c.medical.scenario.learningObjectives = [obj({ kind: "communication", evidence: { facts: [] } })])), ["R13"]);
    expect(broken((c) => (c.medical.scenario.learningObjectives = [obj({ kind: "reasoning", evidence: {} })])).ok).toBe(true);
  });
  it("#140 W7 a key fact cited by no structured objective warns (never fatal); plain strings only: no W7", () => {
    const r = broken((c) => (c.medical.scenario.learningObjectives = [obj()]));
    expect(r.ok).toBe(true);
    const w7 = r.warnings.filter((w) => w.rule === "W7").map((w) => w.message);
    expect(w7.some((m) => m.includes("F-thirst"))).toBe(true);
    expect(w7.some((m) => m.includes("F-vision"))).toBe(false);
    expect(broken((c) => (c.medical.scenario.learningObjectives = ["a", "b"])).warnings.some((w) => w.rule === "W7")).toBe(false);
  });
  it("#140 referencePathRef is optional (deprecated) and still accepted when present", () => {
    expect(broken((c) => delete c.medical.referencePathRef).ok).toBe(true);
    expect(broken((c) => (c.medical.referencePathRef = "refpath-x")).ok).toBe(true);
    expectRules(broken((c) => (c.medical.referencePathRef = 3)), ["shape"]);
  });
});

describe("#140 migrated cases (A2)", () => {
  it.each(FILES)("%s: every objective is structured, every key fact is cited (no W7), one ICE communication objective", (name) => {
    const r = validateCase(load(name));
    expect(r.ok).toBe(true);
    expect(r.warnings.filter((w) => w.rule === "W7")).toEqual([]);
    const los: J[] = load(name).medical.scenario.learningObjectives;
    expect(los.every((o) => typeof o === "object")).toBe(true);
    const ice = los.filter((o) => o.kind === "communication");
    expect(ice).toHaveLength(1);
    expect(ice[0].evidence).toEqual({ ice: ["I-idea", "I-concern", "I-expect"], comm: ["emotional_cues"] });
  });
  it("pneumonia has the allergies-before-antibiotics objective on F-allergy (CM Q4)", () => {
    const los: J[] = load("pneumonia-cap-001").medical.scenario.learningObjectives;
    expect(los.find((o) => o.id === "obj-allergy")?.evidence).toEqual({ facts: ["F-allergy"] });
  });
  it("generated cases (plain-string objectives) still validate", () => {
    const dir = join(CASES_DIR, "generated");
    const files = readdirSync(dir).filter((f) => f.endsWith(".case.json"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const raw = JSON.parse(readFileSync(join(dir, f), "utf8"));
      expect(validateCase(raw).ok, f).toBe(true);
    }
  });
});

describe("validateCase: lint warnings (never fatal)", () => {
  /**
   * Warnings of a mutated copy that must stay valid.
   * @param mutate Mutation.
   * @returns Warning rule ids.
   */
  const warnRules = (mutate: (c: J) => void): string[] => {
    const r = broken(mutate);
    expect(r.ok).toBe(true);
    return r.warnings.map((w) => w.rule);
  };

  it("real t2dm case: only W1", () => {
    expect(new Set(validateCase(load()).warnings.map((w) => w.rule))).toEqual(new Set(["W1"]));
  });
  it("W1 persona text mentions a keyword of a non-spontaneous fact", () => {
    const rules = warnRules((c) => (c.personas[0].mood += " Had a cigarette this morning."));
    expect(rules.filter((r) => r === "W1").length).toBeGreaterThan(validateCase(load()).warnings.length);
  });
  it("W1 also scans innerMonologue", () => {
    const r = broken((c) => (c.personas[0].innerMonologue = "Still smoke a cigarette now and then."));
    expect(r.warnings.some((w) => w.rule === "W1" && w.path === "personas[0].innerMonologue")).toBe(true);
  });
  it("W1 ignores keywords of spontaneous facts", () => {
    const base = validateCase(load()).warnings.length;
    expect(warnRules((c) => (c.personas[0].mood += " Very tired and exhausted.")).length).toBe(base);
  });
  it("W2 open_question fact without topic triggers", () => {
    expect(warnRules((c) => delete fact(c, "F-knee").triggers)).toContain("W2");
  });
  it("W3 allowedTags outside EMOTION_TAGS", () => {
    expect(warnRules((c) => c.personas[0].personality.voice.allowedTags.push("bogus"))).toContain("W3");
  });
  it("W4 non-teaching fact needing a question without topic trigger", () => {
    expect(warnRules((c) => delete fact(c, "F-exercise").triggers)).toContain("W4");
  });
  it("W4/W2 derive the default reveal from disclosurePolicy when reveal is absent", () => {
    // guarded persona 0 -> specific_question -> W4; the open policy of persona 1 would give W2 instead
    const rules = warnRules((c) => { delete fact(c, "F-exercise").reveal; delete fact(c, "F-exercise").triggers; });
    expect(rules).toContain("W4");
    const rules2 = warnRules((c) => { delete fact(c, "F-exercise").reveal; delete fact(c, "F-exercise").triggers; c.personas[0].personality.behaviour.disclosurePolicy = "open"; });
    expect(rules2).toContain("W2");
  });
  it("reveal is optional for non-teaching facts (D-CM19)", () => {
    expect(broken((c) => delete fact(c, "F-exercise").reveal).ok).toBe(true);
  });
  it("W5 / W6 untruth that can never be resolved", () => {
    expect(warnRules((c) => (fact(c, "F-diet").untruth.caughtWhen = []))).toContain("W5");
    expect(warnRules((c) => (fact(c, "F-diet").untruth.caughtWhen = ["rapport>=0.5"]))).toContain("W6");
  });
});

describe("FileCaseRepository with validation", () => {
  it("lists all four real cases with no errors, and exposes warnings separately", async () => {
    const repo = new FileCaseRepository(CASES_DIR);
    const { cases, errors } = await repo.list();
    expect(errors).toEqual([]);
    expect(cases).toHaveLength(4); // #200 added migraine-noaura-001
    expect(Object.keys(await repo.list())).toEqual(["cases", "errors"]);
    expect((await repo.warnings()).every((w) => w.warnings.every((x) => x.rule.startsWith("W")))).toBe(true);
  });

  it("skips a rule-breaking file and reports path, rule and message", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vip-cases-"));
    writeFileSync(join(dir, "good.case.json"), JSON.stringify(load()));
    const bad = load();
    bad.caseId = "bad-vague";
    fact(bad, "F-weight").reveal = "vague_then_full";
    writeFileSync(join(dir, "bad.case.json"), JSON.stringify(bad));
    const { cases, errors } = await new FileCaseRepository(dir).list();
    expect(cases.map((c) => c.caseId)).toEqual(["t2dm-newonset-001"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.file).toBe("bad.case.json");
    expect(errors[0]?.issues[0]).toMatch(/^medical\.facts\[3\]\.vague: R4: /);
  });

  it("preserves persona anchors (innerMonologue, rules.examplePhrases) on the loaded, frozen case", async () => {
    for (const name of FILES) {
      const raw = load(name);
      const c = await new FileCaseRepository(CASES_DIR).get(raw.caseId);
      expect(c).toBeDefined();
      c!.personas.forEach((p, i) => {
        expect(typeof p.innerMonologue).toBe("string");
        expect(p.innerMonologue).toBe(raw.personas[i].innerMonologue);
        expect(p.personality.rules.examplePhrases?.length).toBeGreaterThan(0);
        expect(p.personality.rules.examplePhrases).toEqual(raw.personas[i].personality.rules.examplePhrases);
        expect(Object.isFrozen(p)).toBe(true);
        expect(Object.isFrozen(p.personality.rules.examplePhrases)).toBe(true);
      });
    }
  });

  it("toCaseSummary of a validated case still leaks no hidden data", async () => {
    const c = await new FileCaseRepository(CASES_DIR).get("t2dm-newonset-001");
    const json = JSON.stringify(toCaseSummary(c!));
    const raw = load();
    for (const f of raw.medical.facts) {
      expect(json).not.toContain(f.truth);
      expect(json).not.toContain(f.lay);
    }
    for (const p of raw.personas) {
      expect(json).not.toContain(p.innerMonologue);
      expect(json).not.toContain(p.person.biography);
      expect(json).not.toContain(p.mood);
    }
    expect(json).not.toContain("referencePathRef");
    expect(json).not.toContain("conditions");
    // #140 (D-CM56 Q2): objectives are post-session only, never in the picker / door note summary.
    expect(json).not.toContain("learningObjectives");
    for (const o of raw.medical.scenario.learningObjectives) expect(json).not.toContain(typeof o === "string" ? o : o.text);
  });
});
