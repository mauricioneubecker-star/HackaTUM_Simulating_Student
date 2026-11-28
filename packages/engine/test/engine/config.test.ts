/**
 * T-CM2 S1.0: findRepoRoot, loadEngineConfig, createLlmClient (brief docs/build/T-CM2-engine-core.md §3, §7).
 * No network, no process.chdir, nothing written into the repo.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { EngineConfig, LlmMode, LlmStreamItem } from "@vip/shared";
import { DEFAULT_BRAIN_TIMEOUT_MS } from "@vip/shared";
import { createLlmClient, findRepoRoot, loadEngineConfig } from "../../src/index.js";

const ROOT = resolve(import.meta.dirname, "../../../..");

/**
 * Collect every item a client yields for a trivial request.
 * @param config Engine config passed to createLlmClient.
 * @returns All yielded items.
 */
async function drain(config: EngineConfig): Promise<LlmStreamItem[]> {
  const client = createLlmClient(config);
  const items: LlmStreamItem[] = [];
  for await (const item of client.stream({ model: "none", messages: [], signal: new AbortController().signal })) {
    items.push(item);
  }
  return items;
}

describe("findRepoRoot", () => {
  it("walks up from a workspace folder (apps/agent) to the root", () => {
    expect(findRepoRoot(join(ROOT, "apps/agent"))).toBe(ROOT);
  });

  it("skips package.json files without workspaces (packages/engine)", () => {
    expect(findRepoRoot(join(ROOT, "packages/engine/src"))).toBe(ROOT);
  });

  it("defaults to process.cwd()", () => {
    expect(findRepoRoot()).toBe(ROOT);
  });

  it("throws outside any workspace", () => {
    const outside = mkdtempSync(join(tmpdir(), "vip-root-"));
    expect(() => findRepoRoot(outside)).toThrow(/no package\.json with "workspaces"/);
  });
});

describe("loadEngineConfig", () => {
  it("fills every default for an empty env", () => {
    const cfg = loadEngineConfig({}, { repoRoot: ROOT });
    expect(cfg).toMatchObject({
      speaker: "llm", // D-CM46
      speakerModel: "gpt-5.4-mini",
      llmMode: "live", // D-CM46
      director: "llm", // D-CM46 / #81
      brainModel: "gpt-5.4-mini",
      brainTimeoutMs: DEFAULT_BRAIN_TIMEOUT_MS,
      analyzerTimeoutMs: 350,
      historyTurns: 40,
      allowDebug: false,
      repoRoot: ROOT,
      casesDir: join(ROOT, "cases"),
      logDir: join(ROOT, "logs"),
    });
    for (const key of ["analyzerModel", "reflectorModel", "orderSpeech"]) {
      expect(cfg, `${key} is left out, not undefined`).not.toHaveProperty(key);
    }
  });

  it("#135: ORDER_SPEECH off is the engine's kill switch (orderSpeech false); on / unset leaves the field out", () => {
    for (const v of ["off", "0", "false", "no", " OFF "]) {
      expect(loadEngineConfig({ ORDER_SPEECH: v }, { repoRoot: ROOT }).orderSpeech, v).toBe(false);
    }
    for (const v of ["on", "1", ""]) {
      expect(loadEngineConfig({ ORDER_SPEECH: v }, { repoRoot: ROOT }), v).not.toHaveProperty("orderSpeech");
    }
  });

  it("finds the repo root itself when no repoRoot is given (cwd path)", () => {
    const cfg = loadEngineConfig({});
    expect(cfg.repoRoot).toBe(ROOT);
    expect(cfg.casesDir).toBe(join(ROOT, "cases"));
  });

  it("resolves relative dirs against the root found from inside apps/agent", () => {
    const repoRoot = findRepoRoot(join(ROOT, "apps/agent"));
    const cfg = loadEngineConfig({ CASES_DIR: "cases", VIP_LOG_DIR: "tmp/logs" }, { repoRoot });
    expect(cfg.casesDir).toBe(join(ROOT, "cases"));
    expect(cfg.logDir).toBe(join(ROOT, "tmp/logs"));
  });

  it("keeps absolute dirs", () => {
    const abs = mkdtempSync(join(tmpdir(), "vip-cases-"));
    const cfg = loadEngineConfig({ CASES_DIR: abs, VIP_LOG_DIR: abs }, { repoRoot: ROOT });
    expect(cfg.casesDir).toBe(abs);
    expect(cfg.logDir).toBe(abs);
  });

  it("maps every env var onto its field", () => {
    const cfg = loadEngineConfig(
      {
        SPEAKER: "llm",
        SPEAKER_MODEL: "m",
        LLM_MODE: "live",
        DIRECTOR: "llm",
        BRAIN_MODEL: "b",
        BRAIN_TIMEOUT_MS: "900",
        ANALYZER_MODEL: "a",
        ANALYZER_TIMEOUT_MS: "200",
        REFLECTOR_MODEL: "r",
      },
      { repoRoot: ROOT },
    );
    expect(cfg).toMatchObject({
      speaker: "llm",
      speakerModel: "m",
      llmMode: "live",
      director: "llm",
      brainModel: "b",
      brainTimeoutMs: 900,
      analyzerModel: "a",
      analyzerTimeoutMs: 200,
      reflectorModel: "r",
    });
  });

  it.each([
    ["true", true],
    ["TRUE", true],
    ["1", true],
    ["false", false],
    ["0", false],
    [undefined, false],
  ])("ALLOW_DEBUG=%s → %s", (value, expected) => {
    expect(loadEngineConfig({ ALLOW_DEBUG: value }, { repoRoot: ROOT }).allowDebug).toBe(expected);
  });

  it("treats empty and blank strings as unset (dotenv writes KEY= as '')", () => {
    const cfg = loadEngineConfig(
      { SPEAKER: "", BRAIN_TIMEOUT_MS: "  ", LLM_MODE: "", CASES_DIR: "", BRAIN_MODEL: "" },
      { repoRoot: ROOT },
    );
    expect(cfg.speaker).toBe("llm"); // D-CM46 default
    expect(cfg.brainTimeoutMs).toBe(DEFAULT_BRAIN_TIMEOUT_MS);
    expect(cfg.llmMode).toBe("live"); // D-CM46 default
    expect(cfg.casesDir).toBe(join(ROOT, "cases"));
    expect(cfg.brainModel).toBe("gpt-5.4-mini"); // DIRECTOR unset = llm: default brain model (#81)
  });

  it.each([
    ["SPEAKER", "gpt"],
    ["DIRECTOR", "x"],
    ["LLM_MODE", "x"],
    ["BRAIN_TIMEOUT_MS", "abc"],
    ["BRAIN_TIMEOUT_MS", "-5"],
    ["ANALYZER_TIMEOUT_MS", "1.5"],
    ["ALLOW_DEBUG", "yes"],
  ])("rejects %s=%s with an error naming the variable", (name, value) => {
    expect(() => loadEngineConfig({ [name]: value }, { repoRoot: ROOT })).toThrow(new RegExp(`loadEngineConfig: .*${name}`));
  });

  it("ignores unrelated env keys", () => {
    expect(() => loadEngineConfig({ PATH: "/bin", FOO: "1", OPENAI_API_KEY: "sk-test" }, { repoRoot: ROOT })).not.toThrow();
  });
});

describe("createLlmClient (S1.0: no-op until T-CM3 wires its clients)", () => {
  it("yields nothing with the free config (template speaker, rules director)", async () => {
    const cfg = loadEngineConfig({ SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules" }, { repoRoot: ROOT });
    expect(await drain(cfg)).toEqual([]);
  });

  it.each<LlmMode>(["replay", "fake", "live"])("returns a client and never throws for llmMode=%s", (llmMode) => {
    const client = createLlmClient({ speakerModel: "none", llmMode, speaker: "llm" }, { apiKey: undefined });
    expect(typeof client.stream).toBe("function");
  });

  it("still returns a client for an unvalidated, unknown llmMode", () => {
    const client = createLlmClient({ speakerModel: "none", llmMode: "bogus" as LlmMode });
    expect(typeof client.stream).toBe("function");
  });
});

describe("product defaults (#81, D-CM46)", () => {
  /** Unset env resolves to the paid real-demo defaults; tests pin replay/template via vitest.pin.ts. */
  it("resolves an empty env to speaker llm and llmMode live", () => {
    const cfg = loadEngineConfig({});
    expect(cfg.speaker).toBe("llm");
    expect(cfg.llmMode).toBe("live");
  });
});

describe("default config without a key (#81, D-CM46)", () => {
  /** LLM_MODE=live with no OPENAI_API_KEY must fail fast with a clear error, never hang or fall back silently. */
  it("fails the first live request with a clear no-key error", async () => {
    const cfg = loadEngineConfig({}, { repoRoot: ROOT });
    await expect(drain(cfg)).rejects.toThrow(/no API key/);
  });
});

describe("director and brain defaults (#81)", () => {
  /** Unset DIRECTOR resolves to llm with the default brain model; DIRECTOR=rules needs no brain model (free config). */
  it("resolves unset DIRECTOR/BRAIN_MODEL to llm / gpt-5.4-mini, and rules to no brain model", () => {
    const cfg = loadEngineConfig({}, { repoRoot: ROOT });
    expect(cfg.director).toBe("llm");
    expect(cfg.brainModel).toBe("gpt-5.4-mini");
    expect(loadEngineConfig({ DIRECTOR: "rules" }, { repoRoot: ROOT }).brainModel).toBeUndefined();
    expect(loadEngineConfig({ BRAIN_MODEL: "m-2" }, { repoRoot: ROOT }).brainModel).toBe("m-2");
  });
});
