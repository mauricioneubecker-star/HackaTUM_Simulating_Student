// TODO(T-CM2 #1): delete when @vip/engine exports it
import type { LlmClient, LlmStreamItem } from "@vip/shared";

/**
 * LlmClient that yields nothing and never touches the network (fake engine / template speaker).
 * @returns The no-op client.
 */
export function createNullLlmClient(): LlmClient {
  return {
    // eslint-disable-next-line require-yield
    async *stream(): AsyncIterable<LlmStreamItem> {},
  };
}
