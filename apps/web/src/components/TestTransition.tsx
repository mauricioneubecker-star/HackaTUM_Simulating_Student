/**
 * Black-screen transition when a test result arrives (Mauricio, 2026-11-29): instead of the result just popping in,
 * the whole screen fades to black with a short caption ("Chest X-ray in progress…") and back, like a cut in a film
 * while the patient has the test. Menu and spoken orders alike (both end in a stored result). Purely visual: the call
 * goes on underneath, clicks pass through.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DiagnosticMethod, DiagnosticResult } from "@vip/shared";

/** How long the black screen stays, fade in and out included (styles/app.css `.test-transition`). */
export const TEST_TRANSITION_MS = 2200;

const METHOD_LABEL: Record<DiagnosticMethod, string> = { labs: "Blood tests", ecg: "ECG", xray: "X-ray", mri: "MRI" };

/**
 * Caption of the transition.
 * @param r The new result.
 * @returns E.g. "Chest X-ray in progress…".
 */
export function transitionCaption(r: DiagnosticResult): string {
  const region = r.region ? r.region.replace(/_/g, " ") : "";
  const label = r.method === "xray" && region ? `${region.charAt(0).toUpperCase()}${region.slice(1)} X-ray` : METHOD_LABEL[r.method];
  return `${label} in progress…`;
}

/**
 * Watches the stored results; shows the black screen once per new or changed result.
 * @param props.results The encounter's results (state.results).
 * @returns The overlay (portal to the body) while it runs, else null.
 */
export function TestTransition({ results }: { results: Partial<Record<DiagnosticMethod, DiagnosticResult>> }) {
  const seen = useRef(results);
  const [shown, setShown] = useState<{ caption: string; n: number } | null>(null);

  useEffect(() => {
    const prev = seen.current;
    seen.current = results;
    const fresh = (Object.keys(results) as DiagnosticMethod[]).find((m) => results[m] && results[m] !== prev[m]);
    if (fresh) setShown((s) => ({ caption: transitionCaption(results[fresh]!), n: (s?.n ?? 0) + 1 }));
  }, [results]);

  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), TEST_TRANSITION_MS);
    return () => clearTimeout(t);
  }, [shown]);

  if (!shown) return null;
  return createPortal(
    <div key={shown.n} className="test-transition" aria-live="polite" data-testid="test-transition">
      <p className="test-transition__caption">{shown.caption}</p>
    </div>,
    document.body,
  );
}
