/**
 * Black-screen transition around a diagnostic test (Mauricio, 2026-11-29): the whole screen fades to black with a short
 * caption ("Chest X-ray in progress…") like a cut in a film while the patient has the test. It starts at once on a menu
 * order (before the HTTP answer) and on a result that arrives without one (spoken or chat order). While the screen
 * fades to black the student-visible results stay the PREVIOUS ones; only once it is fully black the new results are
 * swapped in, then the screen fades out, so the result never pops in before the black screen. Purely visual: the call
 * goes on underneath, clicks pass through. Reduced motion: no overlay, results are swapped in directly.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { DiagnosticMethod, DiagnosticResult } from "@vip/shared";

/** Fade to black; equals the `test-transition-in` animation in styles/app.css. */
export const TEST_TRANSITION_COVER_MS = 400;
/** Black time after the result was swapped in (the caption stays readable). */
export const TEST_TRANSITION_HOLD_MS = 900;
/** Fade out; equals the `test-transition-out` animation in styles/app.css. */
export const TEST_TRANSITION_OUT_MS = 700;
/** Longest wait for the answer to a menu order before the screen fades out anyway. */
export const TEST_TRANSITION_MAX_WAIT_MS = 6000;

export type Results = Partial<Record<DiagnosticMethod, DiagnosticResult>>;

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

interface Run {
  n: number;
  caption: string;
  phase: "in" | "out";
  /** Results shown to the student while the screen is not yet black; null = the live ones. */
  freeze: Results | null;
  covered: boolean;
  /** The result for this run has arrived (or none is awaited). */
  got: boolean;
}

/**
 * @returns True when the user asks for reduced motion.
 */
function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

/**
 * Drives the black screen and the results the student sees.
 * @param results The encounter's results (state.results).
 * @param ordered Methods ordered so far (state.ordered); a new one starts the black screen on the click.
 * @returns `shownResults` for every student-visible consumer, and the `overlay` node (portal to the body) or null.
 */
export function useTestTransition(
  results: Results,
  ordered: Partial<Record<DiagnosticMethod, true>> = {},
): { shownResults: Results; overlay: ReactNode } {
  const prev = useRef({ results, ordered });
  const [run, setRun] = useState<Run | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = { results, ordered };
    const fresh = (Object.keys(results) as DiagnosticMethod[]).find((m) => results[m] && results[m] !== before.results[m]);
    const order = (Object.keys(ordered) as DiagnosticMethod[]).find((m) => !before.ordered[m]);
    if (!fresh && !order) return;
    if (reducedMotion()) return;
    setRun((r) => {
      if (fresh) {
        const caption = transitionCaption(results[fresh]!);
        // Already waiting for this answer (menu order): keep the screen, release the results.
        if (r && r.phase === "in" && !r.got) return { ...r, caption, got: true };
        return { n: (r?.n ?? 0) + 1, caption, phase: "in", freeze: before.results, covered: false, got: true };
      }
      if (r && r.phase === "in") return r;
      return { n: (r?.n ?? 0) + 1, caption: `${METHOD_LABEL[order!]} in progress…`, phase: "in", freeze: results, covered: false, got: false };
    });
  }, [results, ordered]);

  const n = run?.n;
  const phase = run?.phase;
  const covered = run?.covered;
  const got = run?.got;

  // Fully black after the fade in.
  useEffect(() => {
    if (n === undefined || phase !== "in") return;
    const t = setTimeout(() => setRun((r) => (r && r.n === n ? { ...r, covered: true } : r)), TEST_TRANSITION_COVER_MS);
    return () => clearTimeout(t);
  }, [n, phase]);

  // Black and answered: swap the results in, keep the black screen a moment, fade out.
  useEffect(() => {
    if (n === undefined || phase !== "in" || !covered || !got) return;
    setRun((r) => (r && r.n === n ? { ...r, freeze: null } : r));
    const t = setTimeout(() => setRun((r) => (r && r.n === n ? { ...r, phase: "out" } : r)), TEST_TRANSITION_HOLD_MS);
    return () => clearTimeout(t);
  }, [n, phase, covered, got]);

  // No answer in time: let go anyway.
  useEffect(() => {
    if (n === undefined || phase !== "in" || got) return;
    const t = setTimeout(
      () => setRun((r) => (r && r.n === n ? { ...r, phase: "out", freeze: null } : r)),
      TEST_TRANSITION_MAX_WAIT_MS,
    );
    return () => clearTimeout(t);
  }, [n, phase, got]);

  // Gone after the fade out.
  useEffect(() => {
    if (n === undefined || phase !== "out") return;
    const t = setTimeout(() => setRun((r) => (r && r.n === n ? null : r)), TEST_TRANSITION_OUT_MS);
    return () => clearTimeout(t);
  }, [n, phase]);

  const overlay = run
    ? createPortal(
        <div key={run.n} className="test-transition" data-phase={run.phase} aria-live="polite" data-testid="test-transition">
          <p className="test-transition__caption">{run.caption}</p>
        </div>,
        document.body,
      )
    : null;
  return { shownResults: run?.freeze ?? results, overlay };
}
