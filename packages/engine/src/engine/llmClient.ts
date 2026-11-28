/**
 * The only place an LLM client is built (T-CM2 owns; T-CM3 wires its clients in during its S1.6 — touchpoint).
 * Agent, server and CLI call `createLlmClient(cfg)` and pass the result to `factory.create({ llm })`.
 */
import { DEFAULT_LLM_MODE, type CreateLlmClient, type LlmClient } from "@vip/shared";

/** Client that yields nothing and never touches the network (also used by the contract suite's default). */
export const NOOP_LLM_CLIENT: LlmClient = {
  // eslint-disable-next-line require-yield
  stream: async function* () {
    // no items
  },
};

/**
 * Build the LLM client for a session, picked by `config.llmMode` (D-CM21).
 * S1.0: returns the no-op client in every mode — T-CM3's `ReplayLlmClient`, `FakeLlmClient` and
 * `createOpenAiLlmClient` don't exist yet, and with the defaults (`speaker: "template"`, `director: "rules"`)
 * nothing calls an LLM anyway. Never reads a key, never constructs `openai`, never throws.
 * Proposed rule for T-CM3 (open point on #1/#2): an LLM is needed only if `speaker === "llm"` or
 * `director !== "rules"`; otherwise no-op whatever `llmMode` says.
 * @param config Engine config (llmMode, speaker, director, models).
 * @param _opts apiKey for `live` (unused until T-CM3 S1.6).
 * @returns A client; the no-op client in S1.0.
 */
export const createLlmClient: CreateLlmClient = (config, _opts) => {
  const mode = config.llmMode ?? DEFAULT_LLM_MODE;
  switch (mode) {
    case "replay":
      return NOOP_LLM_CLIENT; // T-CM3: ReplayLlmClient (D-CM21)
    case "fake":
      return NOOP_LLM_CLIENT; // tests build FakeLlmClient directly
    case "live":
      return NOOP_LLM_CLIENT; // T-CM3 S1.6: createOpenAiLlmClient({ apiKey }) — paid, human yes first (D-MN1)
    default: {
      // Unvalidated input (e.g. a future CLI flag): still return a client, keep the compile-time exhaustiveness check.
      const unknownMode: never = mode;
      void unknownMode;
      return NOOP_LLM_CLIENT;
    }
  }
};
