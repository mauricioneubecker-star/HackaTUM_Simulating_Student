/**
 * @vip/shared: contracts shared by engine, agent, server and web.
 * case.ts = CONTRACTS §1 · protocol.ts = §2 + §4 · turnlog.ts = §3 · runtime.ts + encounter.ts + usage.ts = §5 · pricing.ts (price table, no contract).
 * Types and constants only (fake engine + fixtures under ./testing, vitest contract suite under ./testing/contract).
 */
export * from "./case.js";
export * from "./appearance.js";
export * from "./runtime.js";
export * from "./protocol.js";
export * from "./turnlog.js";
export * from "./encounter.js";
export * from "./pricing.js";
export * from "./usage.js";
export * from "./scorecard.js";
