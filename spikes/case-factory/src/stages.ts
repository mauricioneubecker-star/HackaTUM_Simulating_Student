/**
 * Default stage implementations (#128): stubs. Parts B (disease/persona), C (constraints/audit) and the integrator
 * replace them; `cli.ts` takes a `Stages` object, so every stage stays swappable.
 */
import type { Stages } from "./types.js";

/** Thrown by a stage that is not implemented yet. */
export class NotImplementedError extends Error {
  constructor(stage: string) {
    super(`stage "${stage}" is not implemented yet (filled by parts B/C or the integrator)`);
    this.name = "NotImplementedError";
  }
}

/**
 * Build a stub that throws {@link NotImplementedError}.
 * @param stage Stage name.
 * @returns Async function that always rejects.
 */
const stub = (stage: string) => async (): Promise<never> => {
  throw new NotImplementedError(stage);
};

/** All stages as stubs. */
export const stubStages: Stages = {
  disease: stub("disease"),
  persona: stub("persona"),
  constraints: stub("constraints"),
  fusion: stub("fusion"),
  audit: stub("audit"),
  assemble: stub("assemble"),
};
