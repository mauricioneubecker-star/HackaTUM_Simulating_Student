/**
 * #200 (T-CM106): the showcase demo script of `migraine-noaura-001` through the free path (real engine with
 * `defaultDeps()`, `DIRECTOR=rules`, TemplateSpeaker, no LLM call). The script is the lines marked "demo #n" in
 * `cases/student-lines/migraine-noaura-001.lines.json` plus the MRI order line `mig-ord-01` (demo #10) of the
 * `.orders.json` set; `docs/build/demo-showcase.md` has the feature-coverage table these assertions pin.
 *
 * Asserts for Nina (P-overthinker): the rapport-gated fact is held back first (rapport_too_low) and released after
 * the empathic turns; the painkiller lie is told and then corrected; the rapport-gated concern opens; the MRI order
 * returns the bank's normal head MRI; the affect zone moves usual → strongly stirred (caught lie) → relieved
 * (reassurance). Lea (P-pragmatic), same disease, tells the truth at once and has no gate.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, PatientEngine, PatientReply, PersonaId } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { readZone, type Zone } from "../../src/affect/zone.js";
import { lookupDiagnostic } from "../../src/diagnostics/lookup.js";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { NOOP_LLM_CLIENT } from "../../src/engine/llmClient.js";

const CASE_ID = "migraine-noaura-001";
const CASE: MvpCaseFile = loadRepoCase(CASE_ID);
const LINES_DIR = join(import.meta.dirname, "../../../../cases/student-lines");

/** One labelled line (only the fields used here). */
interface Line {
  id: string;
  text: string;
  note?: string;
}

/**
 * The demo script in order: the "demo #n" lines plus the MRI order line as #10.
 * @returns Lines sorted by demo number.
 */
function demoScript(): { n: number; line: Line }[] {
  const read = (suffix: string): Line[] =>
    (JSON.parse(readFileSync(join(LINES_DIR, `${CASE_ID}.${suffix}.json`), "utf8")) as { lines: Line[] }).lines;
  const rows = read("lines")
    .map((line) => ({ n: Number(/^demo #(\d+)/.exec(line.note ?? "")?.[1] ?? NaN), line }))
    .filter((r) => Number.isFinite(r.n));
  const order = read("orders").find((l) => l.id === "mig-ord-01")!;
  return [...rows, { n: 10, line: order }].sort((a, b) => a.n - b.n);
}

/** What one demo turn produced. */
interface Turn {
  n: number;
  reply: PatientReply;
  text: string;
  events: string[];
  zone: Zone;
  driver?: string;
}

/**
 * Play the demo script on a fresh free engine (opener first, every reply committed as fully heard).
 * @param personaId Persona.
 * @returns Engine and the turns.
 */
async function play(personaId: PersonaId): Promise<{ e: PatientEngine; turns: Turn[] }> {
  const e = createEngineFactory(defaultDeps()).create({
    caseFile: CASE,
    personaId,
    llm: NOOP_LLM_CLIENT,
    config: { speaker: "template", speakerModel: "none", director: "rules" },
    sessionId: `showcase-${personaId}`,
  });
  const opener = await e.open();
  e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
  const baseline = e.profile.voice.baselineAffect!;
  const turns: Turn[] = [];
  for (const { n, line } of demoScript()) {
    const reply = await e.respond(line.text);
    const text = await collectText(reply);
    const done = await reply.done;
    e.commit(reply.replyId, { heardText: text, interrupted: false });
    const z = readZone(reply.plan.affect, baseline);
    turns.push({ n, reply, text, events: done.events ?? [], zone: z.zone, driver: z.driver });
  }
  return { e, turns };
}

/**
 * Releases of one turn as `id:stage` strings.
 * @param t Turn.
 * @returns Fact releases, then ICE ids.
 */
function released(t: Turn): string[] {
  return [...t.reply.plan.releases.map((r) => `${r.id}:${r.toStage}`), ...t.reply.plan.iceReleases.map((r) => r.id)];
}

describe("#200 showcase script (migraine-noaura-001, free rules path)", () => {
  it("the script has 12 turns, numbered 1-12", () => {
    expect(demoScript().map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("Nina (P-overthinker): gated release after rapport, lie told then corrected, concern opens, zones move", async () => {
    const { e, turns } = await play("P-overthinker");
    const at = (n: number): Turn => turns.find((t) => t.n === n)!;

    // Free release on open and specific questions.
    expect(released(at(1))).toEqual(["F-headache:full", "I-idea"]);
    expect(released(at(2))).toEqual(["F-nausea:full", "F-light:full"]);
    expect(released(at(3))).toEqual(["F-onset:full"]);

    // Holding back: the impact on work is rapport-gated; asked early it is deflected.
    expect(released(at(4))).toEqual([]);
    expect(at(4).reply.plan.deflections.map((d) => [d.topic, d.reason])).toEqual([["stress", "rapport_too_low"]]);

    // The lie is told, the pill is released with it.
    expect(released(at(5))).toEqual(["F-analgesics:untruth", "F-pill:full"]);
    expect(at(5).text).toMatch(/paracetamol now and then/);

    // Empathy, then the medication list with reassurance: the lie is caught; embarrassment spikes.
    expect(at(6).reply.plan.analysis.acts).toContain("empathy_statement");
    expect(released(at(7))).toEqual(["F-analgesics:corrected"]);
    expect(at(7).text).toMatch(/ten days a month/);
    expect(at(7).zone).toBe("strongly_stirred");
    expect(at(7).driver).toBe("embarrassment");

    // Rapport-gated concern opens after the next empathic turn; the gated fact follows on the work question.
    expect(released(at(8))).toEqual(["I-concern"]);
    expect(released(at(9))).toEqual(["F-impact:full", "F-work:full"]);

    // Diagnostic order: MRI of the head, answered with the bank's normal head MRI image.
    expect(at(10).reply.plan.orders).toEqual([{ method: "mri", region: "head" }]);
    expect(released(at(10))).toEqual([]);
    const result = lookupDiagnostic(CASE, "mri", "head", { patientSex: "female" });
    expect(result.available).toBe(true);
    expect(result.image?.url).toBe("/api/diagnostic-images/ib-e58b");
    expect(result.report?.impression).toBe("No abnormality on this image.");

    // Reassurance moves the anxious persona below her baseline anxiety: relieved.
    expect(at(11).reply.plan.analysis.acts).toContain("reassurance");
    expect(at(11).zone).toBe("relieved");
    expect(at(11).driver).toBe("anxiety");

    // Closing ends the session with the persona's exit line.
    expect(at(12).reply.plan.end?.exitLine).toBe("Thank you. Honestly, I feel a lot better just having said all that.");
    const snap = e.snapshot();
    expect(snap.facts["F-analgesics"]?.stage).toBe("corrected");
    expect(snap.ice["I-concern"]?.released).toBe(true);
    expect(snap.ended).toBe(true);
    // Zone path: starts usual, never stirred before the lie is caught.
    expect(turns.filter((t) => t.n < 7).every((t) => t.zone === "usual")).toBe(true);
  });

  it("Nina without the empathic turns: the lie holds and the gated items stay closed (average student)", async () => {
    const e = createEngineFactory(defaultDeps()).create({
      caseFile: CASE,
      personaId: "P-overthinker",
      llm: NOOP_LLM_CLIENT,
      config: { speaker: "template", speakerModel: "none", director: "rules" },
      sessionId: "showcase-cold",
    });
    const opener = await e.open();
    e.commit(opener.replyId, { heardText: await collectText(opener), interrupted: false });
    for (const text of [
      "Do you take any medication or painkillers for them?",
      "Could you list all the tablets you take, and on how many days a month?",
      "Is there anything you're worried this might be?",
      "How is all of this affecting your work?",
    ]) {
      const r = await e.respond(text);
      e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
    }
    const snap = e.snapshot();
    expect(snap.facts["F-analgesics"]?.stage).toBe("untruth");
    expect(snap.ice["I-concern"]?.released ?? false).toBe(false);
    expect(snap.facts["F-impact"]?.stage ?? "hidden").toBe("hidden");
  });

  it("Lea (P-pragmatic), same disease: no lie, no gate; the truth comes at once", async () => {
    const { e, turns } = await play("P-pragmatic");
    const at = (n: number): Turn => turns.find((t) => t.n === n)!;
    expect(released(at(4))).toEqual(["F-impact:full"]);
    expect(released(at(5))).toEqual(["F-analgesics:full", "F-pill:full"]);
    expect(released(at(7))).toEqual([]);
    expect(released(at(8))).toEqual(["I-concern"]);
    expect(e.snapshot().ended).toBe(true);
  });
});
