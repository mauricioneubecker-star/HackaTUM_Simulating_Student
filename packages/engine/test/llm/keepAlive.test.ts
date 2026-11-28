/**
 * #83 lever 1: keep-alive dispatcher of the OpenAI client. Local HTTP server only (no network, no key): the server
 * sends no `Keep-Alive: timeout=` hint, like api.openai.com, so the client's own idle timeout decides reuse.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { LlmStreamItem } from "@vip/shared";
import {
  DEFAULT_KEEPALIVE_MS,
  MAX_KEEPALIVE_MS,
  createKeepAliveDispatcher,
  keepAliveMsFromEnv,
} from "../../src/llm/keepAlive.js";
import { createOpenAiLlmClient, keepAliveDispatcherFor } from "../../src/llm/openai.js";

let server: Server | undefined;

/**
 * Starts a local server that answers every request with a tiny chat-completion SSE stream and counts TCP connections.
 * @returns Base URL and a connection counter.
 */
async function sseServer(): Promise<{ baseURL: string; connections: () => number }> {
  let conns = 0;
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = { id: "1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }] };
    res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  });
  server.keepAliveTimeout = 0; // no Keep-Alive hint header: the client's keepAliveTimeout applies
  server.on("connection", () => (conns += 1));
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return { baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, connections: () => conns };
}

/**
 * Drains a stream.
 * @param it Stream.
 * @returns Items.
 */
async function collect(it: AsyncIterable<LlmStreamItem>): Promise<LlmStreamItem[]> {
  const out: LlmStreamItem[] = [];
  for await (const x of it) out.push(x);
  return out;
}

afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server?.closeAllConnections();
  server = undefined;
});

describe("keepAliveMsFromEnv", () => {
  it("defaults, parses, turns off with 0 and caps", () => {
    expect(keepAliveMsFromEnv({})).toBe(DEFAULT_KEEPALIVE_MS);
    expect(keepAliveMsFromEnv({ LLM_KEEPALIVE_MS: "" })).toBe(DEFAULT_KEEPALIVE_MS);
    expect(keepAliveMsFromEnv({ LLM_KEEPALIVE_MS: "30000" })).toBe(30000);
    expect(keepAliveMsFromEnv({ LLM_KEEPALIVE_MS: "0" })).toBe(0);
    expect(keepAliveMsFromEnv({ LLM_KEEPALIVE_MS: "abc" })).toBe(DEFAULT_KEEPALIVE_MS);
    expect(keepAliveMsFromEnv({ LLM_KEEPALIVE_MS: "-5" })).toBe(DEFAULT_KEEPALIVE_MS);
    expect(keepAliveMsFromEnv({ LLM_KEEPALIVE_MS: "99999999" })).toBe(MAX_KEEPALIVE_MS);
  });
});

describe("createKeepAliveDispatcher", () => {
  it("returns undefined when off and an undici Agent of the bundled fetch otherwise", async () => {
    expect(createKeepAliveDispatcher(0)).toBeUndefined();
    const d = createKeepAliveDispatcher(1000);
    expect(d?.constructor.name).toBe("Agent");
    expect(typeof d?.dispatch).toBe("function");
    await d?.close();
  });

  it("the client uses no dispatcher with an injected fetch", () => {
    expect(keepAliveDispatcherFor({ fetch: globalThis.fetch, keepAliveMs: 1000 })).toBeUndefined();
  });
});

describe("createOpenAiLlmClient keep-alive (local server)", () => {
  const req = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };

  it("reuses the connection across an idle gap longer than a short keep-alive would allow", async () => {
    const { baseURL, connections } = await sseServer();
    const client = createOpenAiLlmClient({ apiKey: "test-key", baseURL, keepAliveMs: 5000 });
    await collect(client.stream(req));
    await new Promise((r) => setTimeout(r, 300));
    await collect(client.stream(req));
    expect(connections()).toBe(1);
  });

  it("opens a new connection when the idle gap exceeds the keep-alive (the option really reaches fetch)", async () => {
    const { baseURL, connections } = await sseServer();
    const client = createOpenAiLlmClient({ apiKey: "test-key", baseURL, keepAliveMs: 50 });
    await collect(client.stream(req));
    await new Promise((r) => setTimeout(r, 300));
    await collect(client.stream(req));
    expect(connections()).toBe(2);
  });
});
