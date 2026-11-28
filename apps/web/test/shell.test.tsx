// @vitest-environment jsdom-web
/**
 * Voice-first shell (V0): brand in the sidebar and the page title, the encounter layout with and
 * without the call slot, and the compact composer variant of the voice layout.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Composer } from "../src/components/Composer.js";
import { AppShell } from "../src/components/layout/AppShell.js";
import { EncounterLayout } from "../src/components/layout/EncounterLayout.js";

afterEach(cleanup);

/**
 * Render the encounter layout with marker content per zone.
 * @param withCall Whether the call slot is filled.
 * @returns The interview section.
 */
function renderLayout(withCall: boolean): HTMLElement {
  render(
    <EncounterLayout
      side={<p>side</p>}
      header={<p>header</p>}
      patient={<p>patient</p>}
      {...(withCall ? { call: <p>call</p> } : {})}
      transcript={<p>transcript</p>}
      composer={<p>composer</p>}
    />,
  );
  return screen.getByRole("region", { name: "Patient interview" });
}

describe("brand", () => {
  it("shows the mark LSD and the name Learn Simulate Diagnose in the sidebar", () => {
    render(
      <AppShell active="cases" interviewEnabled={false}>
        <p>content</p>
      </AppShell>,
    );
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav.textContent).toContain("LSD");
    expect(nav.textContent).toContain("Learn Simulate Diagnose");
    expect(nav.textContent).not.toContain("Virtual Interview Patient");
  });

  it("names the page LSD – Learn Simulate Diagnose", () => {
    const html = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
    expect(html).toContain("<title>LSD – Learn Simulate Diagnose</title>");
  });
});

describe("encounter layout", () => {
  it("puts the call bar between the patient frame and the subtitles", () => {
    const section = renderLayout(true);
    expect(section.getAttribute("data-call")).toBe("true");
    const order = [...section.children].map((el) => el.textContent);
    expect(order).toEqual(["header", "patient", "call", "transcript", "composer"]);
  });

  it("renders no call zone in text mode", () => {
    const section = renderLayout(false);
    expect(section.hasAttribute("data-call")).toBe(false);
    expect(section.querySelector(".encounter__call")).toBeNull();
    expect([...section.children].map((el) => el.textContent)).toEqual(["header", "patient", "transcript", "composer"]);
  });
});

describe("composer variants", () => {
  it("is the primary input by default", () => {
    render(<Composer disabled={false} onSend={() => true} />);
    const input = screen.getByRole("textbox", { name: "Message to the patient" }) as HTMLInputElement;
    expect(input.placeholder).toBe("Type your question …");
    expect(input.closest("form")?.getAttribute("data-variant")).toBe("primary");
  });

  it("is a compact fallback in the voice layout", () => {
    render(<Composer disabled={false} onSend={() => true} variant="fallback" />);
    const input = screen.getByRole("textbox", { name: "Message to the patient" }) as HTMLInputElement;
    expect(input.placeholder).toBe("Type instead…");
    expect(input.closest("form")?.getAttribute("data-variant")).toBe("fallback");
  });
});
