// @vitest-environment jsdom-web
/**
 * OrdersPanel (src/components/OrdersPanel.tsx, OD-10 #78): four order buttons, one section per result, lab rows as a
 * plain four-column table that never marks a value as abnormal; the group and each result collapse.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticResult } from "@vip/shared";
import { FIXTURE_DIAGNOSTIC_RESULTS, FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE, FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION } from "@vip/shared/testing";
import { IMAGE_NOT_AVAILABLE, OrdersPanel, RESULT_NOT_AVAILABLE, canRenderImage } from "../src/components/OrdersPanel.js";
import type { State } from "../src/state/session.js";

afterEach(cleanup);

const BUTTONS = ["Order X-ray", "Order MRI", "Order blood count", "Order ECG"];

describe("OrdersPanel", () => {
  it("shows no result text before an order, and four enabled buttons named Order X-ray / MRI / blood count / ECG", () => {
    const { container } = render(<OrdersPanel results={{}} onOrder={() => true} disabled={false} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(BUTTONS);
    for (const name of BUTTONS) expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(false);
    expect(container.querySelectorAll(".orders__result")).toHaveLength(0);
    expect(screen.queryByRole("table")).toBeNull();
    expect(container.textContent).not.toMatch(/Findings|Impression|not available/i);
  });

  it("calls onOrder with the method of the clicked button", () => {
    const onOrder = vi.fn(() => true);
    render(<OrdersPanel results={{}} onOrder={onOrder} disabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Order blood count" }));
    fireEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
    fireEvent.click(screen.getByRole("button", { name: "Chest" }));
    expect(onOrder.mock.calls).toEqual([["labs"], ["xray", "chest"]]);
  });

  it("lab table: four columns, no flag, class or aria text, even when the input row has abnormal: true", () => {
    const labs = {
      ...FIXTURE_DIAGNOSTIC_RESULTS.labs,
      labs: [
        { name: "Sodium", value: 150, unit: "mmol/L", ref: "135-145", abnormal: true, flag: "H" },
        ...FIXTURE_DIAGNOSTIC_RESULTS.labs.labs!.slice(1),
      ],
    } as unknown as DiagnosticResult;
    render(<OrdersPanel results={{ labs }} onOrder={() => true} disabled={false} />);
    const section = screen.getByRole("region", { name: "Fixture panel result" });
    expect(within(section).getByRole("heading", { name: "Fixture panel" })).toBeTruthy();
    const table = within(section).getByRole("table");
    const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Name", "Value", "Unit", "Reference"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Sodium", "150", "mmol/L", "135-145"]);
    expect(within(rows[2]!).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Urine dipstick", "negative", "", "negative"]);
    // Nothing singles out a value: no class, data or aria attribute on rows / cells, no flag text.
    for (const el of table.querySelectorAll("tr, td, th")) {
      expect(el.getAttributeNames(), el.outerHTML).toEqual(el.tagName === "TH" ? ["scope"] : []);
    }
    expect(table.querySelectorAll("strong, b, em, svg, img, [class], [style]")).toHaveLength(0);
    expect(section.textContent).not.toMatch(/abnormal|\bH\b|high|low|↑|↓|\*/i);
  });

  it("falls back to the title Blood count without a panel title", () => {
    const { title: _title, ...labs } = FIXTURE_DIAGNOSTIC_RESULTS.labs;
    render(<OrdersPanel results={{ labs }} onOrder={() => true} disabled={false} />);
    expect(screen.getByRole("heading", { name: "Blood count" })).toBeTruthy();
  });

  it("xray / mri: findings, impression and the image placeholder", () => {
    const mri: DiagnosticResult = { method: "mri", available: true, report: { findings: "MRI findings text." } };
    render(<OrdersPanel results={{ xray: FIXTURE_DIAGNOSTIC_RESULTS.xray, mri }} onOrder={() => true} disabled={false} />);
    const xray = screen.getByRole("region", { name: "X-ray result" });
    expect(xray.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.xray.report!.findings);
    expect(xray.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.xray.report!.impression);
    expect(within(xray).getByText(IMAGE_NOT_AVAILABLE)).toBeTruthy();
    const mriSection = screen.getByRole("region", { name: "MRI result" });
    expect(mriSection.textContent).toContain("MRI findings text.");
    expect(mriSection.textContent).not.toContain("Impression");
    expect(within(mriSection).getByText(IMAGE_NOT_AVAILABLE)).toBeTruthy();
  });

  it("ecg: findings, no placeholder", () => {
    render(<OrdersPanel results={{ ecg: FIXTURE_DIAGNOSTIC_RESULTS.ecg }} onOrder={() => true} disabled={false} />);
    const ecg = screen.getByRole("region", { name: "ECG result" });
    expect(ecg.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULTS.ecg.report!.findings);
    expect(ecg.textContent).not.toContain(IMAGE_NOT_AVAILABLE);
    expect(ecg.textContent).not.toContain("Impression");
  });

  it("available false: not available in this case", () => {
    render(<OrdersPanel results={{ mri: FIXTURE_DIAGNOSTIC_RESULTS.mri }} onOrder={() => true} disabled={false} />);
    const mri = screen.getByRole("region", { name: "MRI result" });
    expect(within(mri).getByText(RESULT_NOT_AVAILABLE)).toBeTruthy();
    expect(mri.textContent).not.toContain(IMAGE_NOT_AVAILABLE);
  });

  it("shows results in fixed order: X-ray, MRI, blood count, ECG", () => {
    const { container } = render(<OrdersPanel results={{ ...FIXTURE_DIAGNOSTIC_RESULTS }} onOrder={() => true} disabled={false} />);
    const order = [...container.querySelectorAll(".orders__result")].map((s) => s.getAttribute("data-method"));
    expect(order).toEqual(["xray", "mri", "labs", "ecg"]);
  });

  it("results sit in a polite live region that exists before the first result", () => {
    const { container, rerender } = render(<OrdersPanel results={{}} onOrder={() => true} disabled={false} />);
    const live = container.querySelector(".orders__results");
    expect(live?.getAttribute("aria-live")).toBe("polite");
    rerender(<OrdersPanel results={{ ecg: FIXTURE_DIAGNOSTIC_RESULTS.ecg }} onOrder={() => true} disabled={false} />);
    expect(container.querySelector(".orders__results")).toBe(live);
    expect(within(live as HTMLElement).getByRole("region", { name: "ECG result" })).toBeTruthy();
  });

  it("disabled blocks clicks", () => {
    const onOrder = vi.fn(() => true);
    render(<OrdersPanel results={{}} onOrder={onOrder} disabled />);
    for (const name of BUTTONS) {
      const button = screen.getByRole("button", { name }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(onOrder).not.toHaveBeenCalled();
  });
  it("collapses: the group and each result have a toggle; the result just ordered opens and the others close", () => {
    const body = (method: string): HTMLElement => document.getElementById(`orders-result-${method}`)!;
    /** Controlled wrapper: an order is answered at once with the fixture result. */
    function Host() {
      const [results, setResults] = useState<State["results"]>({});
      return (
        <OrdersPanel
          results={results}
          disabled={false}
          onOrder={(method) => {
            setResults((r) => ({ ...r, [method]: FIXTURE_DIAGNOSTIC_RESULTS[method] }));
            return true;
          }}
        />
      );
    }
    render(<Host />);
    expect(screen.queryByRole("button", { name: /Ordered diagnostics/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
    fireEvent.click(screen.getByRole("button", { name: "Chest" }));
    expect(screen.getByRole("button", { name: "Ordered diagnostics (1)" }).getAttribute("aria-expanded")).toBe("true");
    expect(body("xray").hidden).toBe(false);
    // a second order opens itself and closes the first
    fireEvent.click(screen.getByRole("button", { name: "Order ECG" }));
    expect(screen.getByRole("button", { name: "Ordered diagnostics (2)" })).toBeTruthy();
    expect(body("ecg").hidden).toBe(false);
    expect(body("xray").hidden).toBe(true);
    // by hand: reopen the first, both are open; close it again
    const xrayToggle = screen.getByRole("button", { name: "X-ray" });
    fireEvent.click(xrayToggle);
    expect(xrayToggle.getAttribute("aria-expanded")).toBe("true");
    expect(body("xray").hidden).toBe(false);
    expect(body("ecg").hidden).toBe(false);
    fireEvent.click(xrayToggle);
    expect(body("xray").hidden).toBe(true);
    // the group toggle hides the whole list and shows it again, the order buttons stay
    const group = screen.getByRole("button", { name: "Ordered diagnostics (2)" });
    fireEvent.click(group);
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("orders-results")!.hidden).toBe(true);
    expect(screen.getByRole("button", { name: "Order MRI" })).toBeTruthy();
    // ordering while the group is closed opens it again
    fireEvent.click(screen.getByRole("button", { name: "Order MRI" }));
    fireEvent.click(screen.getByRole("button", { name: "Head" }));
    expect(document.getElementById("orders-results")!.hidden).toBe(false);
    expect(body("mri").hidden).toBe(false);
    expect(body("ecg").hidden).toBe(true);
  });

  describe("regions and images (#133)", () => {
    it("X-ray / MRI open a region picker; a region orders, Cancel closes without an order", () => {
      const onOrder = vi.fn(() => true);
      render(<OrdersPanel results={{}} onOrder={onOrder} disabled={false} />);
      const xray = screen.getByRole("button", { name: "Order X-ray" });
      expect(xray.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(xray);
      expect(xray.getAttribute("aria-expanded")).toBe("true");
      const group = screen.getByRole("group", { name: "X-ray: choose a region" });
      expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual([
        "Chest",
        "Head",
        "Hand",
        "Knee",
        "Lumbar spine",
        "Cancel",
      ]);
      expect(onOrder).not.toHaveBeenCalled();
      fireEvent.click(within(group).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("group")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Order MRI" }));
      fireEvent.click(within(screen.getByRole("group", { name: "MRI: choose a region" })).getByRole("button", { name: "Knee" }));
      expect(screen.queryByRole("group")).toBeNull();
      // Labs / ECG order at once and close an open picker.
      fireEvent.click(screen.getByRole("button", { name: "Order X-ray" }));
      fireEvent.click(screen.getByRole("button", { name: "Order ECG" }));
      expect(screen.queryByRole("group")).toBeNull();
      expect(onOrder.mock.calls).toEqual([["mri", "knee"], ["ecg"]]);
    });

    it("a disabled panel closes the picker, and it stays closed when the panel is enabled again", () => {
      const { rerender } = render(<OrdersPanel results={{}} onOrder={() => true} disabled={false} />);
      const xray = screen.getByRole("button", { name: "Order X-ray" });
      fireEvent.click(xray);
      expect(screen.getByRole("group")).toBeTruthy();
      expect(xray.getAttribute("aria-controls")).toBe("orders-regions");
      rerender(<OrdersPanel results={{}} onOrder={() => true} disabled={true} />);
      expect(screen.queryByRole("group")).toBeNull();
      rerender(<OrdersPanel results={{}} onOrder={() => true} disabled={false} />);
      expect(screen.queryByRole("group")).toBeNull();
      expect(xray.getAttribute("aria-expanded")).toBe("false");
      expect(xray.hasAttribute("aria-controls")).toBe(false);
    });

    it("Escape, Cancel and a region give focus back to the X-ray / MRI button", () => {
      render(<OrdersPanel results={{}} onOrder={() => true} disabled={false} />);
      const mri = screen.getByRole("button", { name: "Order MRI" });
      fireEvent.click(mri);
      fireEvent.keyDown(screen.getByRole("button", { name: "Head" }), { key: "Escape" });
      expect(screen.queryByRole("group")).toBeNull();
      expect(document.activeElement).toBe(mri);
      fireEvent.click(mri);
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(document.activeElement).toBe(mri);
      fireEvent.click(mri);
      fireEvent.click(screen.getByRole("button", { name: "Knee" }));
      expect(document.activeElement).toBe(mri);
    });

    it("Escape works from the order button too, and never reaches an outer Escape handler (call-look drawer)", () => {
      const outer = vi.fn();
      document.addEventListener("keydown", outer);
      try {
        render(<OrdersPanel results={{}} onOrder={() => true} disabled={false} />);
        const xray = screen.getByRole("button", { name: "Order X-ray" });
        fireEvent.click(xray);
        fireEvent.keyDown(xray, { key: "Escape" });
        expect(screen.queryByRole("group")).toBeNull();
        fireEvent.click(xray);
        fireEvent.keyDown(screen.getByRole("button", { name: "Hand" }), { key: "Escape" });
        expect(screen.queryByRole("group")).toBeNull();
        expect(outer).not.toHaveBeenCalled();
        // With no picker open, Escape is not ours: it reaches the outer handler.
        fireEvent.keyDown(xray, { key: "Escape" });
        expect(outer).toHaveBeenCalledTimes(1);
      } finally {
        document.removeEventListener("keydown", outer);
      }
    });

    it("a CC BY-SA image is not rendered until the image credits page exists (CONTRACTS §2): placeholder instead", () => {
      expect(canRenderImage("Mikael Häggström, CC0")).toBe(true);
      expect(canRenderImage("Someone, CC BY 4.0")).toBe(true);
      expect(canRenderImage("Hellerhoff, CC BY-SA 4.0")).toBe(false);
      const sa: DiagnosticResult = {
        ...FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE,
        image: { ...FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.image!, attribution: "Hellerhoff, CC BY-SA 4.0" },
      };
      render(<OrdersPanel results={{ xray: sa }} onOrder={() => true} disabled={false} />);
      const section = screen.getByRole("region", { name: "X-ray · Hand result" });
      expect(within(section).queryByRole("img")).toBeNull();
      expect(section.textContent).not.toContain("Hellerhoff");
      expect(within(section).getByText(IMAGE_NOT_AVAILABLE)).toBeTruthy();
    });

    it("an image that fails to load falls back to the placeholder; a new order of the same image tries again", () => {
      const { rerender } = render(<OrdersPanel results={{ xray: FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE }} onOrder={() => true} disabled={false} />);
      const section = screen.getByRole("region", { name: "X-ray · Hand result" });
      fireEvent.error(within(section).getByRole("img"));
      expect(within(section).queryByRole("img")).toBeNull();
      expect(within(section).getByText(IMAGE_NOT_AVAILABLE)).toBeTruthy();
      const again: DiagnosticResult = { ...FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE };
      rerender(<OrdersPanel results={{ xray: again }} onOrder={() => true} disabled={false} />);
      expect(within(screen.getByRole("region", { name: "X-ray · Hand result" })).getByRole("img")).toBeTruthy();
    });

    it("a result with an image shows it with the credit line and no placeholder; the title names the region", () => {
      render(<OrdersPanel results={{ xray: FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE }} onOrder={() => true} disabled={false} />);
      const section = screen.getByRole("region", { name: "X-ray · Hand result" });
      const img = within(section).getByRole("img", { name: "X-ray image, hand" }) as HTMLImageElement;
      expect(img.getAttribute("src")).toBe(FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.image!.url);
      expect(section.textContent).toContain(`Image: ${FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.image!.attribution}`);
      expect(section.textContent).toContain(FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.report!.findings);
      expect(within(section).queryByText(IMAGE_NOT_AVAILABLE)).toBeNull();
    });

    it("a region result without an image keeps the placeholder", () => {
      render(<OrdersPanel results={{ xray: FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION }} onOrder={() => true} disabled={false} />);
      const section = screen.getByRole("region", { name: "X-ray · Hand result" });
      expect(within(section).queryByRole("img")).toBeNull();
      expect(within(section).getByText(IMAGE_NOT_AVAILABLE)).toBeTruthy();
    });
  });
});
