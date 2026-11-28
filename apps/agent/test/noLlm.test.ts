import { afterEach, describe, expect, it, vi } from "vitest";
import { createLlmClient, loadEngineConfig } from "@vip/engine";

afterEach(() => vi.unstubAllGlobals());

describe("default agent config makes no LLM call", () => {
  it("SPEAKER=template + DIRECTOR=rules gives a no-op client and no network request", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = loadEngineConfig({ SPEAKER: "template", DIRECTOR: "rules", LLM_MODE: "live" }, { repoRoot: process.cwd() });
    const client = createLlmClient(cfg, { apiKey: "sk-test-not-used" });
    const items: unknown[] = [];
    for await (const item of client.stream({ model: "x", messages: [] } as never)) items.push(item);
    expect(items).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
