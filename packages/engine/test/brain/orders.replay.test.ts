/**
 * #135 (T-LM9): diagnostic orders end to end and free. The real engine with DIRECTOR=llm on the replay brain (the
 * labelled order lines of cases/student-lines/<caseId>.orders.json) and the template speaker; the last block adds the
 * Encounter, as the server builds it. No network.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type { DiagnosticResult, PatientEngine, TurnLogLine } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { createEncounter } from "../../src/encounter/index.js";
import { findRepoRoot, loadEngineConfig } from "../../src/engine/config.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { createLlmClient } from "../../src/engine/llmClient.js";
import { normalizeUtterance } from "../../src/llm/replay.js";

const REPO = findRepoRoot(import.meta.dirname);
const LINES_DIR = join(REPO, "cases/student-lines");
const CASE_IDS = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"] as const;

/** One labelled order line. */
interface OrderLine {
  id: string;
  text: string;
  kind: string;
  topics: string[];
  acts: string[];
  mayTrigger: string[];
  orders?: { method: string; region?: string; evidence?: string }[];
}

/**
 * @param caseId Case id.
 * @param suffix File suffix (`lines` or `orders`).
 * @returns The lines of that file.
 */
function linesOf(caseId: string, suffix: "lines" | "orders"): OrderLine[] {
  return (JSON.parse(readFileSync(join(LINES_DIR, `${caseId}.${suffix}.json`), "utf8")) as { lines: OrderLine[] }).lines;
}

/** The engine config as the server reads it from the environment (explicit env object, never process.env). */
const CONFIG = loadEngineConfig(
  { ENGINE: "real", DIRECTOR: "llm", LLM_MODE: "replay", BRAIN_MODEL: "replay", SPEAKER: "template" },
  { repoRoot: REPO },
);
const LLM = createLlmClient(CONFIG);

/**
 * A fresh session with its opener heard.
 * @param caseId Case.
 * @returns The engine at turn 0.
 */
async function session(caseId: string): Promise<PatientEngine> {
  const caseFile = loadRepoCase(caseId);
  const e = createEngineFactory().create({ caseFile, personaId: caseFile.personas[0]!.id, llm: LLM, config: CONFIG });
  const r = await e.open();
  e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return e;
}

/**
 * One student turn, streamed and committed as fully heard.
 * @param e Engine.
 * @param text Student utterance.
 * @returns Reply and reply result.
 */
async function turn(e: PatientEngine, text: string) {
  const reply = await e.respond(text);
  const heard = await collectText(reply);
  const result = await reply.done;
  e.commit(reply.replyId, { heardText: heard, interrupted: false });
  return { reply, result };
}

describe("cases/student-lines/*.orders.json", () => {
  it("one file per case, next to its .lines.json", () => {
    const files = readdirSync(LINES_DIR);
    const cases = files.filter((f) => f.endsWith(".lines.json")).map((f) => f.replace(".lines.json", "")).sort();
    expect(files.filter((f) => f.endsWith(".orders.json")).map((f) => f.replace(".orders.json", "")).sort()).toEqual(cases);
    expect(cases).toEqual([...CASE_IDS]);
  });

  it.each(CASE_IDS)("%s: valid labels, unique ids and texts, no text shared with the .lines.json set", (caseId) => {
    const file = JSON.parse(readFileSync(join(LINES_DIR, `${caseId}.orders.json`), "utf8")) as { caseId: string; review: string };
    expect(file.caseId).toBe(caseId);
    expect(file.review).toBe("unreviewed");
    const lines = linesOf(caseId, "orders");
    expect(lines.length).toBeGreaterThanOrEqual(8);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    const texts = lines.map((l) => normalizeUtterance(l.text));
    expect(new Set(texts).size).toBe(texts.length);
    const base = new Set(linesOf(caseId, "lines").map((l) => normalizeUtterance(l.text)));
    for (const t of texts) expect(base.has(t), t).toBe(false);
    for (const l of lines) {
      expect(l.mayTrigger, l.id).toEqual([]); // the replay brain proposes no release on these lines
      for (const o of l.orders ?? []) {
        expect(DIAGNOSTIC_METHODS, l.id).toContain(o.method);
        if (o.region !== undefined) {
          expect(IMAGING_REGIONS, l.id).toContain(o.region);
          expect(["xray", "mri"], l.id).toContain(o.method);
        }
        if (o.evidence !== undefined) expect(normalizeUtterance(l.text), l.id).toContain(normalizeUtterance(o.evidence));
      }
    }
    // Positives and negatives, and one imaging order without a region (the ask-back case of step A2).
    expect(lines.filter((l) => l.orders?.length).length).toBeGreaterThanOrEqual(5);
    expect(lines.filter((l) => !l.orders?.length).length).toBeGreaterThanOrEqual(2);
    expect(lines.some((l) => l.orders?.some((o) => o.method === "xray" && o.region === undefined))).toBe(true);
  });
});

describe("orders through the replay brain (real engine, template speaker)", () => {
  // `order_guarded` lines carry a wrong topic label on purpose; they have their own test below.
  it.each(CASE_IDS.flatMap((id) => linesOf(id, "orders").filter((l) => l.kind !== "order_guarded").map((l) => [id, l.id, l] as const)))(
    "%s %s: the plan carries exactly the labelled orders; an order releases nothing",
    async (caseId, _id, line) => {
      const e = await session(caseId);
      const { reply, result } = await turn(e, line.text);
      expect(result.director?.source, (result.events ?? []).join(", ")).toBe("llm");
      const expected = (line.orders ?? []).map((o) => ({ method: o.method, ...(o.region ? { region: o.region } : {}) }));
      if (expected.length) expect(reply.plan.orders).toEqual(expected);
      else expect("orders" in reply.plan).toBe(false);
      expect(reply.plan.analysis.topics).toEqual(line.topics);
      // An order releases nothing. A history question may get the case's past_history teaching points, from the
      // rule floor only (the replay brain proposes none).
      const released = [...reply.plan.releases, ...reply.plan.iceReleases];
      if (expected.length) expect(released).toEqual([]);
      else for (const r of released) expect(r.because, r.id).toMatch(/^rule_floor\|addressed:past_history/);
      expect((result.events ?? []).filter((ev) => /^(order_dropped|topic_dropped|release_dropped)/.test(ev))).toEqual([]);
    },
  );

  it("angina: 'I'm going to order a chest X-ray.' orders the X-ray and leaves the chest-pain fact hidden", async () => {
    const e = await session("angina-stable-001");
    const { reply } = await turn(e, "I'm going to order a chest X-ray.");
    expect(reply.plan.orders).toEqual([{ method: "xray", region: "chest" }]);
    expect(reply.plan.analysis.topics).toEqual([]);
    expect(e.snapshot().facts["F-pain"]?.stage).toBe("hidden");
  });

  it("angina: a brain that labels the order words with pain_site is corrected by the guard (order_guarded line)", async () => {
    const line = linesOf("angina-stable-001", "orders").find((l) => l.kind === "order_guarded")!;
    expect(line.topics).toEqual(["pain_site"]);
    const e = await session("angina-stable-001");
    const { reply, result } = await turn(e, line.text);
    expect(result.director?.source, (result.events ?? []).join(", ")).toBe("llm");
    expect(reply.plan.orders).toEqual([{ method: "xray", region: "chest" }]);
    expect(reply.plan.analysis.topics).toEqual([]);
    expect(result.events).toContain("topic_dropped_order:pain_site");
    expect([...reply.plan.releases, ...reply.plan.iceReleases]).toEqual([]);
    expect(e.snapshot().facts["F-pain"]?.stage).toBe("hidden");
  });

  it("angina: 'Have you ever had a chest X-ray?' is a history question: past_history, no order", async () => {
    const e = await session("angina-stable-001");
    const { reply } = await turn(e, "Have you ever had a chest X-ray?");
    expect(reply.plan.analysis.topics).toEqual(["past_history"]);
    expect(reply.plan.orders).toBeUndefined();
    expect(e.snapshot().facts["F-pain"]?.stage).toBe("hidden");
  });
});

describe("orders through the Encounter (text mode, as the server builds it)", () => {
  /**
   * A text Encounter on the real engine with an in-memory log.
   * @param orderDetection The kill switch (`ORDER_SPEECH`).
   * @returns Encounter, a function for one heard turn, the results and the turn lines.
   */
  async function encounter(orderDetection = true) {
    const caseFile = loadRepoCase("angina-stable-001");
    const engine = createEngineFactory().create({ caseFile, personaId: "P-downplayer", llm: LLM, config: CONFIG });
    const lines: TurnLogLine[] = [];
    const enc = createEncounter({
      engine,
      caseFile,
      logger: { write: (l) => void lines.push(l), close: async () => undefined },
      mode: "text",
      debug: false,
      allowDebug: false,
      models: { speaker: "template" },
      orderDetection,
    });
    const results: DiagnosticResult[] = [];
    enc.on((ev) => {
      if (ev.kind === "state" && ev.event.type === "diagnostic_result") results.push(ev.event.result);
    });
    const say = async (text?: string): Promise<void> => {
      const r = text === undefined ? await enc.open() : await enc.turn(text);
      let heard = "";
      for await (const d of r.text) heard += d;
      await enc.commit(r.replyId, { heardText: heard, interrupted: false });
    };
    await say();
    return { enc, say, results, lines };
  }

  it("ECG, chest X-ray, an X-ray without a region and a history question", async () => {
    const { say, results, lines } = await encounter();
    await say("Let's get an ECG.");
    expect(results.map((r) => [r.method, r.region, r.available])).toEqual([["ecg", undefined, true]]);
    expect(lines.at(-1)?.events).toContain("order:ecg");
    await say("I'm going to order a chest X-ray.");
    expect(results.map((r) => [r.method, r.region])).toEqual([["ecg", undefined], ["xray", "chest"]]);
    expect(lines.at(-1)?.events).toContain("order:xray:chest");
    expect(lines.at(-1)?.released).toEqual([]);
    await say("Let's get an X-ray.");
    expect(results).toHaveLength(2);
    expect(lines.at(-1)?.events).toContain("order_incomplete:xray");
    await say("Have you ever had a chest X-ray?");
    expect(results).toHaveLength(2);
    expect((lines.at(-1)?.events ?? []).filter((e) => e.startsWith("order"))).toEqual([]);
  });

  it("kill switch: nothing is placed", async () => {
    const { say, results, lines } = await encounter(false);
    await say("Let's get an ECG.");
    expect(results).toEqual([]);
    expect((lines.at(-1)?.events ?? []).filter((e) => e.startsWith("order"))).toEqual([]);
  });
});
