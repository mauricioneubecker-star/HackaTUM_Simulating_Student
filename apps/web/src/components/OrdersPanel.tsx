/**
 * Diagnostic orders (OD-10, #78): four order buttons and, per ordered method, its fixed result from the case file,
 * grouped under a collapsible "Ordered diagnostics" list of collapsible result cards.
 * Student-visible in both modes. Lab rows are shown exactly as name, value, unit and reference range: nothing marks a
 * value as abnormal (reading it against the range is the student's job). Results never change what the patient says.
 * Every field is rendered one by one, so an unexpected key on a result can never reach the screen.
 * #133: X-ray / MRI first ask for the region (a small picker under the buttons); a result with an image-bank image shows
 * it under the report with its credit line (author, licence). The image comes from the server
 * (`DiagnosticResult.image.url`, checked by the parser), never from the web bundle. CC BY-SA images are not rendered
 * until the web has the general "Image credits" page (CONTRACTS §2 Images / Credits); they show the placeholder.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { DiagnosticMethod, DiagnosticResult, ImagingRegion, LabValue } from "@vip/shared";
import { IMAGING_REGIONS, ORDER_METHODS } from "../protocol/parse.js";
import type { State } from "../state/session.js";
import { orderButtonLabel, orderLabel, regionLabel } from "./labels.js";

/** X-ray and MRI: the methods that ask for a region and may carry an image (#132 / #133). */
type ImagingMethod = Extract<DiagnosticMethod, "xray" | "mri">;

/**
 * @param method A diagnostic method.
 * @returns True for X-ray and MRI.
 */
function isImaging(method: DiagnosticMethod): method is ImagingMethod {
  return method === "xray" || method === "mri";
}

/** Shown for an available X-ray / MRI result without an image: the report is all the case has for this order. */
export const IMAGE_NOT_AVAILABLE = "Image not available in this case.";
/**
 * Whether the web may render an image with this credit line. CONTRACTS §2 (Images / Credits): until the general
 * "Image credits" page exists, a client does not render CC BY-SA images (`attribution` ends in `CC BY-SA <version>`).
 * @param attribution `DiagnosticResult.image.attribution` (author, licence).
 * @returns False for a CC BY-SA image.
 */
export function canRenderImage(attribution: string): boolean {
  return !/\bCC BY-SA\b/i.test(attribution);
}

/** Shown when the case defines no result for the ordered method (`available: false`). */
export const RESULT_NOT_AVAILABLE = "Not available in this case.";

export interface OrdersPanelProps {
  /** Results of this encounter, one per ordered method. */
  results: State["results"];
  /** Order one method (X-ray / MRI with the picked region); false if it was not sent. */
  onOrder(method: DiagnosticMethod, region?: ImagingRegion): boolean;
  /** True outside the active encounter (connecting, ending). */
  disabled: boolean;
}

/**
 * Scroll the nearest scrolling ancestor (the side panel) so the top of `el` shows. Unlike `scrollIntoView` this moves
 * only that one container, never a clipped panel or the page.
 * @param el The element to show.
 */
function scrollTopIntoView(el: HTMLElement): void {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const { overflowY } = getComputedStyle(box);
    if ((overflowY !== "auto" && overflowY !== "scroll") || box.scrollHeight <= box.clientHeight) continue;
    const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop = Math.max(0, box.scrollTop + offset - 8);
    return;
  }
}

/**
 * The lab rows as a plain four-column table.
 * @param props.rows The rows (name, value, unit, ref).
 * @returns The table.
 */
function LabTable({ rows }: { rows: LabValue[] }) {
  return (
    <div className="orders__labs-wrap">
      <table className="orders__labs">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Value</th>
            <th scope="col">Unit</th>
            <th scope="col">Reference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              <td>{row.name}</td>
              <td>{String(row.value)}</td>
              <td>{row.unit}</td>
              <td>{row.ref}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The body of one result section.
 * @param props.result The result.
 * @returns Lab table, report text, or the "not available" line.
 */
function ResultBody({ result }: { result: DiagnosticResult }) {
  if (!result.available) return <p className="orders__note">{RESULT_NOT_AVAILABLE}</p>;
  const imaging = isImaging(result.method);
  return (
    <>
      {result.labs && <LabTable rows={result.labs} />}
      {result.report && (
        <dl className="orders__report">
          <dt>Findings</dt>
          <dd>{result.report.findings}</dd>
          {result.report.impression !== undefined && (
            <>
              <dt>Impression</dt>
              <dd>{result.report.impression}</dd>
            </>
          )}
        </dl>
      )}
      {imaging && <ResultImage result={result} />}
    </>
  );
}

/**
 * The image of an X-ray / MRI result with its credit line, or the placeholder when there is none, its licence may not
 * be rendered yet (`canRenderImage`), or it fails to load (404, server down).
 * @param props.result An available X-ray / MRI result.
 * @returns Figure or placeholder.
 */
function ResultImage({ result }: { result: DiagnosticResult }) {
  // Keyed to the result object, not the url: a new order of the same region (same url) tries the image again.
  const [failed, setFailed] = useState<DiagnosticResult | null>(null);
  const image = result.image;
  if (!image || !canRenderImage(image.attribution) || failed === result) {
    return <p className="orders__note">{IMAGE_NOT_AVAILABLE}</p>;
  }
  return (
    <figure className="orders__image">
      <img
        src={image.url}
        alt={`${orderLabel(result.method)} image${result.region ? `, ${regionLabel(result.region).toLowerCase()}` : ""}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(result)}
      />
      <figcaption className="orders__credit">Image: {image.attribution}</figcaption>
    </figure>
  );
}

/**
 * Render the order buttons and, under "Ordered diagnostics", the results so far (fixed order: X-ray, MRI, blood
 * count, ECG). The group and each result collapse: a result that just arrived opens and the others close, so the side
 * panel stays short; the student can open and close any of them by hand.
 * @param props See OrdersPanelProps.
 * @returns The panel.
 */
export function OrdersPanel({ results, onOrder, disabled }: OrdersPanelProps) {
  const [last, setLast] = useState<DiagnosticMethod | null>(null);
  const [picking, setPicking] = useState<ImagingMethod | null>(null);
  const orderButtons = useRef<Partial<Record<DiagnosticMethod, HTMLButtonElement | null>>>({});
  const [groupOpen, setGroupOpen] = useState(true);
  const [open, setOpen] = useState<Partial<Record<DiagnosticMethod, boolean>>>({});
  const sections = useRef<Partial<Record<DiagnosticMethod, HTMLElement | null>>>({});
  const lastResult = last === null ? undefined : results[last];
  const count = ORDER_METHODS.filter((method) => results[method]).length;

  // The result just ordered: open it alone, open the group, and bring its top into view (the side panel scrolls).
  useEffect(() => {
    if (last === null || lastResult === undefined) return;
    setOpen(Object.fromEntries(ORDER_METHODS.map((method) => [method, method === last])));
    setGroupOpen(true);
  }, [last, lastResult]);
  useEffect(() => {
    if (last === null || lastResult === undefined) return;
    const el = sections.current[last];
    if (el) scrollTopIntoView(el);
    // Only when a result arrives, not on every manual toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last, lastResult]);

  // A picker never survives a disabled panel (connecting, ending): it would come back by itself on re-enable.
  useEffect(() => {
    if (disabled) setPicking(null);
  }, [disabled]);

  /**
   * Close the region picker and give focus back to its X-ray / MRI button (the focused region button unmounts).
   * @param method The method whose picker was open.
   */
  const closePicker = (method: ImagingMethod): void => {
    setPicking(null);
    orderButtons.current[method]?.focus();
  };

  /**
   * Escape closes an open picker, from its own order button or from inside the picker. The event stops here, so an
   * outer Escape handler (the call look's drawer, CallLook.tsx) does not also close the panel around it.
   * @param e The key event.
   */
  const onPickerEscape = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== "Escape" || !picking) return;
    e.stopPropagation();
    e.preventDefault();
    closePicker(picking);
  };

  return (
    <section className="orders" aria-labelledby="orders-title">
      <h3 className="orders__title" id="orders-title">
        Diagnostics
      </h3>
      <div className="orders__buttons">
        {ORDER_METHODS.map((method) => (
          <button
            key={method}
            type="button"
            className="btn btn--secondary orders__button"
            disabled={disabled}
            ref={(el) => {
              orderButtons.current[method] = el;
            }}
            {...(isImaging(method)
              ? {
                  "aria-expanded": picking === method,
                  ...(picking === method ? { "aria-controls": "orders-regions", onKeyDown: onPickerEscape } : {}),
                }
              : {})}
            onClick={() => {
              if (isImaging(method)) setPicking((p) => (p === method ? null : method));
              else {
                setPicking(null);
                if (onOrder(method)) setLast(method);
              }
            }}
          >
            {orderButtonLabel(method)}
          </button>
        ))}
      </div>
      {picking && !disabled && (
        <div
          className="orders__regions"
          id="orders-regions"
          role="group"
          aria-label={`${orderLabel(picking)}: choose a region`}
          onKeyDown={onPickerEscape}
        >
          <span className="orders__regions-label">{orderLabel(picking)} of:</span>
          {IMAGING_REGIONS.map((region) => (
            <button
              key={region}
              type="button"
              className="btn btn--secondary orders__region"
              onClick={() => {
                const method = picking;
                closePicker(method);
                if (onOrder(method, region)) setLast(method);
              }}
            >
              {regionLabel(region)}
            </button>
          ))}
          <button type="button" className="btn btn--ghost orders__region" onClick={() => closePicker(picking)}>
            Cancel
          </button>
        </div>
      )}
      {count > 0 && (
        <button
          type="button"
          className="orders__toggle orders__toggle--group"
          aria-expanded={groupOpen}
          aria-controls="orders-results"
          onClick={() => setGroupOpen((v) => !v)}
        >
          <span>Ordered diagnostics ({count})</span>
        </button>
      )}
      {/* Always rendered, so screen readers announce each result as it is added. */}
      <div className="orders__results" id="orders-results" aria-live="polite" hidden={count > 0 && !groupOpen}>
        {ORDER_METHODS.map((method) => {
          const result = results[method];
          if (!result) return null;
          const base = result.title ?? orderLabel(method);
          const title = result.region ? `${base} · ${regionLabel(result.region)}` : base;
          // Open unless closed by hand or by a newer result (a result this panel did not see ordered starts open).
          const isOpen = open[method] ?? true;
          return (
            <section
              key={method}
              className="orders__result"
              data-method={method}
              data-open={isOpen || undefined}
              aria-label={`${title} result`}
              ref={(el) => {
                sections.current[method] = el;
              }}
            >
              <h4 className="orders__result-title">
                <button
                  type="button"
                  className="orders__toggle"
                  aria-expanded={isOpen}
                  aria-controls={`orders-result-${method}`}
                  onClick={() => setOpen((o) => ({ ...o, [method]: !isOpen }))}
                >
                  <span>{title}</span>
                </button>
              </h4>
              <div className="orders__result-body" id={`orders-result-${method}`} hidden={!isOpen}>
                <ResultBody result={result} />
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
