import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ENGINE_DIR = fileURLToPath(new URL("../..", import.meta.url));

describe.skipIf(Boolean(process.env.VIP_LIVE))("test pin beats the outer environment (#81)", () => {
  it("keeps replay/template when LLM_MODE=live, SPEAKER=llm, DIRECTOR=llm and a key are exported", () => {
    const run = spawnSync("npx", ["vitest", "run", "test/pin/pinEnv.test.ts"], {
      cwd: ENGINE_DIR,
      encoding: "utf8",
      env: { ...process.env, LLM_MODE: "live", SPEAKER: "llm", DIRECTOR: "llm", ENGINE: "real", OPENAI_API_KEY: "sk-not-a-real-key" },
    });
    expect(run.stdout + run.stderr).toMatch(/2 passed/);
    expect(run.status).toBe(0);
  }, 60_000);
});
