import { describe, expect, it } from "vitest";
import { loadEngineConfig } from "../../src/engine/config.js";

/** Inner check, run directly and by pinOverride.test.ts with paid values exported. Skipped on VIP_LIVE runs. */
describe.skipIf(Boolean(process.env.VIP_LIVE))("test environment pin (#81)", () => {
  it("pins free modes and an empty API key", () => {
    expect(process.env.LLM_MODE).toBe("replay");
    expect(process.env.SPEAKER).toBe("template");
    expect(process.env.DIRECTOR).toBe("rules");
    expect(process.env.OPENAI_API_KEY).toBe("");
  });

  it("makes loadEngineConfig(process.env) free", () => {
    const cfg = loadEngineConfig(process.env);
    expect(cfg.llmMode).toBe("replay");
    expect(cfg.speaker).toBe("template");
    expect(cfg.director).toBe("rules");
  });
});
