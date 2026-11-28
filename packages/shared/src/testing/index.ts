/**
 * @vip/shared/testing: fakes and golden fixtures for callers of the engine and the protocol.
 * Browser- and runtime-safe (no vitest, no node:*). The vitest contract suite lives in
 * `@vip/shared/testing/contract` (test files only).
 */
export { fakeEngineFactory } from "./fakeEngine.js";
export * from "./fixtures.js";
