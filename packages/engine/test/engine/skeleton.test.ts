/**
 * T-CM2 S1.0: the @vip/engine surface exists with the right shapes, so T-CM3/4/5/6/11 can import it now.
 * Stubs are tested through src/engine/stubs.js, not through defaultDeps(), so T-CM3's swap to personaDeps()
 * (its S1.6) does not turn these tests red.
 */
import { describe, expect, it } from "vitest";
import type { EngineDeps, SpeakerContext } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import * as engine from "../../src/index.js";
import { NOOP_LLM_CLIENT } from "../../src/engine/llmClient.js";
import { notImplemented, stubPersonaDeps, TemplateSpeaker } from "../../src/engine/stubs.js";

const T_CM2_EXPORTS = [
  "createEngineFactory",
  "defaultDeps",
  "TemplateSpeaker",
  "findRepoRoot",
  "loadEngineConfig",
  "createLlmClient",
  "FileCaseRepository",
  "toCaseSummary",
  "createTurnLogger",
];

describe("@vip/engine exports", () => {
  it("exports every T-CM2 name as a function and keeps T-CM6's Encounter exports", () => {
    const names = Object.keys(engine);
    expect(names).toEqual(expect.arrayContaining([...T_CM2_EXPORTS, "createEncounter", "buildTurnLogLine"]));
    for (const name of T_CM2_EXPORTS) {
      expect(typeof (engine as Record<string, unknown>)[name], name).toBe("function");
    }
  });
});

describe("defaultDeps", () => {
  it("builds every required EngineDeps field without throwing", () => {
    const deps: EngineDeps = engine.defaultDeps();
    for (const key of ["analyzer", "policy", "affectModel", "markupParser", "now"] as const) {
      expect(typeof deps[key], key).toBe("function");
    }
    expect(typeof deps.personaFactory.build).toBe("function");
    expect(typeof deps.voiceStyler.instructions).toBe("function");
    expect(typeof deps.speakers.template).toBe("function");
    expect(typeof deps.speakers.llm).toBe("function");
    expect(typeof deps.now()).toBe("number");
  });
});

describe("stubs (S1.0)", () => {
  it("names the checkpoint in not-implemented errors", () => {
    expect(notImplemented("S1.4a").message).toBe("not implemented (T-CM2 S1.4a)");
  });

  it("the llm speaker stub says it is not wired yet", async () => {
    const speaker = stubPersonaDeps().speakers.llm(NOOP_LLM_CLIENT, { speakerModel: "none" });
    const run = async () => {
      for await (const _ of speaker.stream({} as SpeakerContext, new AbortController().signal)) {
        // never reached
      }
    };
    await expect(run()).rejects.toThrow(/LlmSpeaker not wired/);
  });

  it("TemplateSpeaker is constructible; its stream is S1.4a", async () => {
    const speaker = new TemplateSpeaker();
    const run = async () => {
      for await (const _ of speaker.stream({} as SpeakerContext, new AbortController().signal)) {
        // never reached
      }
    };
    await expect(run()).rejects.toThrow(/not implemented \(T-CM2 S1\.4a\)/);
  });
});

describe("createEngineFactory", () => {
  it("returns a factory with and without overrides; create() is S1.4a", () => {
    expect(() => engine.createEngineFactory()).not.toThrow();
    const factory = engine.createEngineFactory({ now: () => 0 });
    expect(() =>
      factory.create({
        caseFile: loadRepoCase("angina-stable-001"),
        personaId: "P-downplayer",
        llm: NOOP_LLM_CLIENT,
        config: { speakerModel: "none" },
      }),
    ).toThrow(/not implemented \(T-CM2 S1\.4a\)/);
  });
});
