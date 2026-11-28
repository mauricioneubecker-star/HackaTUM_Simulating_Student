/** @vip/engine entry point (T-CM2 owns; other tasks add their export lines, docs/build/README.md §3). */
// T-CM6 S1.0: Encounter layer.
export { createEncounter, buildTurnLogLine } from "./encounter/index.js";
