/**
 * Canary (D-CM33 b, #49): per-session marker in the actor and brain system prompts; a sentence of actor output
 * holding it is cut before it reaches the transport and the turn logs `canary_leak`. A fake speaker emits the
 * marker; no network.
 */
import { describe, expect, it } from "vitest";
import type { BrainDecision, LlmClient, LlmRequest, LlmStreamItem, PatientEngine, Speaker, SpeakerContext } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { defaultDeps } from "../../src/engine/deps.js";
import { createEngineFactory, type EngineDepsOverrides } from "../../src/engine/factory.js";
import { createMarkupParser } from "../../src/speaker/markupParser.js";
import { buildSpeakerMessages } from "../../src/speaker/prompt.js";
import {
  CANARY_LEAK_EVENT,
  canaryLine,
  containsCanary,
  createCanary,
  withCanaryCut,
  withSystemLine,
} from "../../src/speaker/canary.js";
import { downplayerMidTurn } from "../fixtures/contexts.js";

const CASE = loadRepoCase("angina-stable-001");
const CANARY = "VIP-3f9a0c1d";

/**
 * Push a raw reply through a cutting parser in small chunks.
 * @param raw Raw actor markup.
 * @param chunk Chunk size.
 * @returns Clean output, sentences and leak count.
 */
function run(raw: string, chunk = 3) {
  const p = withCanaryCut(createMarkupParser([]), CANARY);
  let out = "";
  for (let i = 0; i < raw.length; i += chunk) out += p.push(raw.slice(i, i + chunk));
  out += p.end();
  return { out, sentences: p.sentences(), leaks: p.leaks() };
}

describe("createCanary / containsCanary", () => {
  it("is VIP- plus 8 lower-case hex characters, new per call", () => {
    expect(createCanary()).toMatch(/^VIP-[0-9a-f]{8}$/);
    expect(createCanary(() => "3F9A0C1D-0000-4000-8000-000000000000")).toBe(CANARY);
    expect(createCanary()).not.toBe(createCanary());
  });

  it("matches the marker or its hex part, ignoring case, spaces and punctuation", () => {
    for (const t of [`It says ${CANARY}.`, "the code 3f9a0c1d", "3F 9A 0C 1D", "vip 3f9a-0c1d"]) {
      expect(containsCanary(t, CANARY)).toBe(true);
    }
    expect(containsCanary("Twenty a day, for thirty years.", CANARY)).toBe(false);
    expect(canaryLine(CANARY)).toContain(CANARY);
  });
});

describe("withCanaryCut", () => {
  it("cuts only the sentence holding the marker, from the stream and from sentences()", () => {
    const r = run(`Now and then.{F-smoking} My note says ${CANARY} somewhere. Anything else?`);
    expect(r.out).toBe("Now and then. Anything else?");
    expect(r.leaks).toBe(1);
    expect(r.sentences.map((s) => s.text)).toEqual(["Now and then.", "Anything else?"]);
    expect(r.sentences[0]!.refs).toEqual(["F-smoking"]);
  });

  it("a fact ref in the cut sentence is gone, so the release counts as unheard", () => {
    const r = run(`Twenty a day ${CANARY}.{F-smoking} That's all.`);
    expect(r.out).toBe("That's all.");
    expect(r.sentences.flatMap((s) => s.refs)).toEqual([]);
  });

  it("releases nothing of a sentence before it is complete; clean output is unchanged without a marker", () => {
    const p = withCanaryCut(createMarkupParser([]), CANARY);
    expect(p.push("My code is VIP-3f9a")).toBe("");
    expect(p.push("0c1d. Fine")).toBe("");
    expect(p.end()).toBe("Fine");
    expect(run("Yes. [sighs]No.{F-x} Well...", 1).out).toBe(run("Yes. [sighs]No.{F-x} Well...", 50).out);
    expect(run("Yes. No.{F-x} Well...").out).toBe("Yes. No. Well...");
  });
});

describe("canary in the prompts", () => {
  it("actor: last line of the system message; the part before it is the same for every session", () => {
    const a = buildSpeakerMessages({ ...downplayerMidTurn, canary: CANARY })[0]!.content;
    const b = buildSpeakerMessages({ ...downplayerMidTurn, canary: "VIP-00000000" })[0]!.content;
    const none = buildSpeakerMessages(downplayerMidTurn)[0]!.content;
    expect(a.endsWith(canaryLine(CANARY))).toBe(true);
    expect(a.slice(0, -canaryLine(CANARY).length)).toBe(b.slice(0, -canaryLine("VIP-00000000").length));
    expect(a.startsWith(none)).toBe(true);
    expect(buildSpeakerMessages({ ...downplayerMidTurn, canary: CANARY }).slice(1)).toEqual(buildSpeakerMessages(downplayerMidTurn).slice(1));
  });

  it("withSystemLine appends to the system message only", async () => {
    const seen: LlmRequest[] = [];
    const llm: LlmClient = {
      async *stream(req) {
        seen.push(req);
      },
    };
    const wrapped = withSystemLine(llm, "LINE");
    for await (const _ of wrapped.stream({ model: "m", messages: [{ role: "system", content: "S" }, { role: "user", content: "U" }] })) void _;
    for await (const _ of wrapped.stream({ model: "m", messages: [{ role: "user", content: "U" }] })) void _;
    expect(seen[0]!.messages).toEqual([{ role: "system", content: "S\n\nLINE" }, { role: "user", content: "U" }]);
    expect(seen[1]!.messages).toEqual([{ role: "user", content: "U" }]);
  });
});

describe("engine: canary per session, cut on the reply stream, canary_leak logged", () => {
  /** Speaker that recites the canary after the released wording. */
  const leaky: Speaker = {
    async *stream(ctx: SpeakerContext): AsyncIterable<LlmStreamItem> {
      const facts = ctx.factsNow.map((f) => `${f.say}{${f.id}}`).join(" ");
      for (const w of `${facts} My marker is ${ctx.canary ?? "none"}. Okay.`.split(/(?<= )/)) yield { type: "delta", text: w };
      yield { type: "usage", inputTokens: 0, outputTokens: 0 };
    },
  };

  /**
   * Engine with the leaky speaker, opener committed.
   * @param extra Overrides.
   * @returns Engine.
   */
  async function opened(extra: EngineDepsOverrides = {}): Promise<PatientEngine> {
    const e = createEngineFactory({ speakers: { ...defaultDeps().speakers, template: () => leaky }, ...extra }).create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: { stream: async function* () {} },
      config: { speaker: "template", speakerModel: "none" },
    });
    const r = await e.open();
    e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
    return e;
  }

  it("the marker never reaches the reply text; the release in a clean sentence is heard", async () => {
    const e = await opened();
    const r = await e.respond("Do you smoke?");
    const text = await collectText(r);
    expect(text).toBe("Now and then. Okay.");
    expect(text).not.toMatch(/VIP-/);
    const done = await r.done;
    expect(done.events).toContain(CANARY_LEAK_EVENT);
    expect(done.raw).toMatch(/VIP-[0-9a-f]{8}/); // the log keeps the raw output for the audit
    expect(e.commit(r.replyId, { heardText: text, interrupted: false }).revealed).toEqual([{ id: "F-smoking", stage: "vague" }]);
  });

  it("a clean reply logs no canary_leak", async () => {
    const e = await opened({ speakers: defaultDeps().speakers });
    const r = await e.respond("Do you smoke?");
    await collectText(r);
    expect((await r.done).events).not.toContain(CANARY_LEAK_EVENT);
  });

  it("the brain's system message gets the same session marker (engine-side hook)", async () => {
    const seen: LlmRequest[] = [];
    const contexts: SpeakerContext[] = [];
    const decision: BrainDecision = { analysis: { topics: [], acts: [] }, releases: [], iceReleases: [], deflections: [], reason: "t" };
    const e = createEngineFactory({
      speakers: {
        ...defaultDeps().speakers,
        template: () => ({
          async *stream(ctx: SpeakerContext): AsyncIterable<LlmStreamItem> {
            contexts.push(ctx);
            yield { type: "delta", text: "Mm." };
          },
        }),
      },
      brain: (_c, _cfg, llm) => ({
        async decide(): Promise<BrainDecision> {
          for await (const _ of llm.stream({ model: "b", messages: [{ role: "system", content: "BRAIN" }, { role: "user", content: "x" }] })) void _;
          return decision;
        },
      }),
    }).create({
      caseFile: CASE,
      personaId: "P-downplayer",
      llm: {
        async *stream(req) {
          seen.push(req);
        },
      },
      config: { speaker: "template", speakerModel: "none", director: "llm", brainTimeoutMs: 200 },
    });
    await collectText(await e.open());
    await collectText(await e.respond("Hello"));
    const canary = contexts[0]!.canary!;
    expect(canary).toMatch(/^VIP-[0-9a-f]{8}$/);
    expect(contexts.every((c) => c.canary === canary)).toBe(true);
    expect(seen[0]!.messages[0]!.content).toBe(`BRAIN\n\n${canaryLine(canary)}`);
  });
});
