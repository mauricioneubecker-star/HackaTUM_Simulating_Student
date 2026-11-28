/**
 * Public case summary for the case picker (T-CM2). Real in S1.0b.
 */
import type { CaseSummary, MvpCaseFile } from "@vip/shared";
import { notImplemented } from "../engine/stubs.js";

/**
 * Strip a case to what the browser may see (no facts, truth, rules or conditions).
 * @param _c Validated case.
 * @returns Summary for `GET /api/cases`.
 */
export function toCaseSummary(_c: MvpCaseFile): CaseSummary {
  throw notImplemented("S1.0b");
}
