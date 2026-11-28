/**
 * Test environment pin (#81, D-CM46): the product defaults are ENGINE=real, SPEAKER=llm, LLM_MODE=live (paid), so every
 * vitest project sets these as `test.env`. Vitest applies `test.env` over the shell environment inside the workers, so
 * a developer's exported variables or a repo-root `.env` (never loaded by tests; only the agent/server mains and
 * scripts call dotenv) cannot switch a test to a paid mode. Only `VIP_LIVE=1` runs (`npm run test:live`) skip the pin.
 */

/**
 * Env overrides for a vitest project.
 * @param live Whether this is a live run (`VIP_LIVE` set): then nothing is pinned.
 * @returns `test.env` entries: free/offline switches and an empty OPENAI_API_KEY (an accidental live call fails fast, no spend).
 */
export function pinnedTestEnv(live: boolean = Boolean(process.env.VIP_LIVE)): Record<string, string> {
  if (live) return {};
  return { SPEAKER: "template", LLM_MODE: "replay", DIRECTOR: "rules", OPENAI_API_KEY: "" };
}
