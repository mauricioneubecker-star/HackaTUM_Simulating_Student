/**
 * Reusable PatientEngine contract suite (vitest). Asserts stages and refs, never wording,
 * so the fake engine (@vip/shared/testing) and the real engine (@vip/engine) stay in sync.
 *
 * Import only from test files: `import { runEngineContract } from "@vip/shared/testing/contract"`.
 * (Kept out of the `@vip/shared/testing` index because it imports vitest and node:fs, and the
 * agent/server import the fake engine from that index at runtime.)
 *
 *   runEngineContract("fake engine", fakeEngineFactory);
 *   runEngineContract("real engine (template)", createEngineFactory(), { config: { speaker: "template", speakerModel: "none" } });
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MvpCaseFile, PersonaId } from "../case.js";
import type { EngineConfig, LlmClient, PatientEngine, PatientEngineFactory, PatientReply } from "../runtime.js";

/** Options for runEngineContract; defaults: angina-stable-001 / P-downplayer, silent LLM, template speaker. */
export interface EngineContractOptions {
  /** Case to play (default: cases/angina-stable-001.case.json, loaded from the repo). */
  caseFile?: MvpCaseFile;
  /** Persona (default P-downplayer). The default questions below assume the angina case. */
  personaId?: PersonaId;
  /** LLM client (default: yields nothing; real engine with speaker "template" never calls it). */
  llm?: LlmClient;
  /** Engine config (default `{ speaker: "template", speakerModel: "none" }`). */
  config?: EngineConfig;
  /**
   * Does a plain follow-up ("Really, only one glass of wine?") catch the persona's alcohol lie? Default true (fake
   * engine / fake policy). Real case rules: false for P-downplayer, whose `caughtWhen` also needs `rapport>=0.7`, so
   * the lie is maintained (RUNBOOK §4 #9); the test then asserts `untruth` stays.
   */
  lieCaughtOnFollowUp?: boolean;
}

/**
 * Load a case file from the repo's cases/ folder.
 * @param caseId Case id (file name without `.case.json`).
 * @returns The parsed (unvalidated) case.
 */
export function loadRepoCase(caseId: string): MvpCaseFile {
  const file = join(import.meta.dirname, "../../../../cases", `${caseId}.case.json`);
  return JSON.parse(readFileSync(file, "utf8")) as MvpCaseFile;
}

/**
 * Collect a reply's streamed clean text.
 * @param reply Reply in flight.
 * @returns Full clean text.
 */
export async function collectText(reply: PatientReply): Promise<string> {
  let s = "";
  for await (const d of reply.text) s += d;
  return s;
}

/**
 * Stream a reply to the end and commit it as fully heard.
 * @param engine Engine that produced the reply.
 * @param reply Reply in flight.
 * @returns The clean text.
 */
async function hearAll(engine: PatientEngine, reply: PatientReply): Promise<string> {
  const text = await collectText(reply);
  engine.commit(reply.replyId, { heardText: text, interrupted: false });
  return text;
}

/**
 * Register the PatientEngine contract tests for one factory.
 * Each test opens a fresh engine and commits the opener first (sequential protocol, CONTRACTS §5).
 * @param name Label of the implementation under test.
 * @param factory Factory to test.
 * @param opts Case, persona, LLM and config overrides.
 * @returns Nothing; registers a vitest `describe` block.
 */
export function runEngineContract(name: string, factory: PatientEngineFactory, opts: EngineContractOptions = {}): void {
  const caseFile = opts.caseFile ?? loadRepoCase("angina-stable-001");
  const personaId = opts.personaId ?? "P-downplayer";
  const llm: LlmClient = opts.llm ?? { stream: async function* () {} };
  const config: EngineConfig = opts.config ?? { speaker: "template", speakerModel: "none" };
  const persona = caseFile.personas.find((p) => p.id === personaId);
  const spontaneous = new Set(caseFile.medical.facts.filter((f) => f.reveal === "spontaneous").map((f) => f.id));

  /**
   * Create an engine and commit its opener.
   * @returns The engine at turn 0, opener heard.
   */
  async function opened(): Promise<PatientEngine> {
    const e = factory.create({ caseFile, personaId, llm, config, sessionId: "contract" });
    await hearAll(e, await e.open());
    return e;
  }

  describe(`PatientEngine contract: ${name}`, () => {
    it("opener: turn 0, non-empty text, releases only spontaneous facts", async () => {
      const e = factory.create({ caseFile, personaId, llm, config, sessionId: "contract" });
      const r = await e.open();
      expect(r.turn).toBe(0);
      expect((await collectText(r)).trim().length).toBeGreaterThan(0);
      for (const rel of r.plan.releases) expect(spontaneous.has(rel.id), rel.id).toBe(true);
      expect(r.tts.voice).toBe(e.profile.voice.ttsVoice);
      expect(e.snapshot().turn).toBe(0);
    });

    it("vague_then_full: vague first, full on a later ask", async () => {
      const e = await opened();
      const r1 = await e.respond("Do you smoke?");
      expect(r1.plan.releases.map((x) => [x.id, x.toStage])).toContainEqual(["F-smoking", "vague"]);
      await hearAll(e, r1);
      expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
      await hearAll(e, await e.respond("How many cigarettes a day?"));
      expect(e.snapshot().facts["F-smoking"]?.stage).toBe("full");
    });

    const caught = opts.lieCaughtOnFollowUp ?? true;
    it(`lie: untruth first, ${caught ? "corrected" : "maintained"} on a plain follow-up`, async () => {
      const e = await opened();
      const r1 = await e.respond("Do you drink alcohol?");
      expect(r1.plan.releases.map((x) => [x.id, x.toStage])).toContainEqual(["F-alcohol", "untruth"]);
      await hearAll(e, r1);
      expect(e.snapshot().facts["F-alcohol"]?.stage).toBe("untruth");
      await hearAll(e, await e.respond("Really, only one glass of wine?"));
      expect(e.snapshot().facts["F-alcohol"]?.stage).toBe(caught ? "corrected" : "untruth");
    });

    it("interrupted commit: released fact stays unheard and hidden", async () => {
      const e = await opened();
      const r = await e.respond("Does anything run in your family?");
      expect(r.plan.releases.map((x) => x.id)).toContain("F-family");
      await collectText(r);
      const res = e.commit(r.replyId, { heardText: "My", interrupted: true });
      expect(res.unheard).toContain("F-family");
      expect(res.revealed.map((x) => x.id)).not.toContain("F-family");
      expect(e.snapshot().facts["F-family"]?.stage).toBe("hidden");
    });

    it("closed world: unknown topic releases nothing", async () => {
      const e = await opened();
      const r = await e.respond("Have you travelled to the tropics?");
      expect(r.plan.releases).toEqual([]);
      expect((await collectText(r)).trim().length).toBeGreaterThan(0);
    });

    it("not_in_case: a detected topic that no fact covers is deflected", async () => {
      const e = await opened();
      const r = await e.respond("Have you travelled abroad recently?");
      expect(r.plan.releases).toEqual([]);
      expect(r.plan.deflections).toContainEqual({ topic: "travel", reason: "not_in_case" });
    });

    it("end trigger: a closing utterance ends with the persona's exit line; a summary does not", async () => {
      const exitLine = persona?.endTriggers.find((t) => t.if === "closing")?.exitLine;
      expect(exitLine).toBeTruthy();
      const e = await opened();
      const recap = await e.respond("So, to summarise, you've had chest pain for a few weeks.");
      expect(recap.plan.end).toBeUndefined();
      await hearAll(e, recap);
      const r = await e.respond("Thank you, that's all for today.");
      expect(r.plan.end?.exitLine).toBe(exitLine);
      await hearAll(e, r);
      expect(e.snapshot().ended).toBe(true);
    });

    it("autocommit: respond() without commit counts the previous reply as heard", async () => {
      const e = await opened();
      const r1 = await e.respond("Do you smoke?");
      await collectText(r1);
      await hearAll(e, await e.respond("Any allergies?"));
      expect(e.snapshot().facts["F-smoking"]?.stage).toBe("vague");
    });

    it("commit of an unknown replyId is a no-op", async () => {
      const e = await opened();
      expect(e.commit("nope", { heardText: "x", interrupted: false })).toEqual({
        revealed: [],
        iceRevealed: [],
        unheard: [],
      });
    });
  });
}
