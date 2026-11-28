/**
 * Diagnostic orders (OD-10 / D-CM45, D-CM50, #77): the one place that turns `medical.diagnostics` of a case into the
 * `DiagnosticResult` a student sees. A pure lookup: no LLM, no session state, no randomness, and nothing here can
 * change what the patient knows or says. CONTRACTS §2 0.3.10.
 */
import type { DiagnosticMethod, DiagnosticResult, LabValue, MvpCaseFile } from "@vip/shared";

/**
 * Look up the result of one order in the case file.
 * @param caseFile The case being played (not mutated).
 * @param method What the student ordered.
 * @returns The result; `available: false` (and nothing else) when the case defines none for this method.
 */
export function lookupDiagnostic(caseFile: MvpCaseFile, method: DiagnosticMethod): DiagnosticResult {
  const d = caseFile.medical.diagnostics;
  if (method === "labs") {
    if (d.labs.length === 0) return { method, available: false };
    // Field by field, never a spread: a case row may carry extra keys (the schema is loose), and no marker for
    // abnormal values may ever reach the student.
    const labs = d.labs.map((l): LabValue => ({ name: l.name, value: l.value, unit: l.unit, ref: l.ref }));
    return { method, available: true, ...(d.labsPanel ? { title: d.labsPanel } : {}), labs };
  }
  if (method === "ecg") {
    return d.ecg ? { method, available: true, report: { findings: d.ecg.report } } : { method, available: false };
  }
  const img = d.imaging?.find((i) => i.modality === method);
  if (!img) return { method, available: false };
  return { method, available: true, report: { findings: img.report, ...(img.impression ? { impression: img.impression } : {}) } };
}
