// @vitest-environment jsdom-web
/**
 * Voice-first shell (V0): brand in the sidebar and the page title, the encounter layout with and
 * without the call slot, and the compact composer variant of the voice layout.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    expect(order).toEqual(["header", "patient", "callShow conversation", "transcript", "composer"]);
  });

  it("voice: the conversation is folded away by default and the toggle shows / hides it (composer stays)", () => {
    const section = renderLayout(true);
    const transcript = section.querySelector(".encounter__transcript") as HTMLElement;
    expect(section.getAttribute("data-chat")).toBe("closed");
    expect(transcript.hidden).toBe(true);
    expect(section.querySelector(".encounter__composer")?.hasAttribute("hidden")).toBe(false);
    const toggle = screen.getByRole("button", { name: "Show conversation" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(section.getAttribute("data-chat")).toBe("open");
    expect(transcript.hidden).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Hide conversation" }));
    expect(transcript.hidden).toBe(true);
  });

  it("text mode: the conversation is always shown, no toggle", () => {
    const section = renderLayout(false);
    expect((section.querySelector(".encounter__transcript") as HTMLElement).hidden).toBe(false);
    expect(screen.queryByRole("button", { name: /conversation/ })).toBeNull();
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

describe("patient info toggle (phones, #143)", () => {
  it("keeps the side panel markup and adds a toggle closed by default", () => {
    renderLayout(false);
    const aside = screen.getByRole("complementary", { name: "Patient information" });
    expect(aside.textContent).toBe("side");
    expect(aside.classList.contains("encounter__side")).toBe(true);
    expect(aside.getAttribute("data-info")).toBe("closed");
    const toggle = screen.getByRole("button", { name: "Patient info" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe(aside.id);
  });

  it("opens and closes the side panel", () => {
    renderLayout(false);
    const aside = screen.getByRole("complementary", { name: "Patient information" });
    fireEvent.click(screen.getByRole("button", { name: "Patient info" }));
    expect(aside.getAttribute("data-info")).toBe("open");
    fireEvent.click(screen.getByRole("button", { name: "Hide patient info" }));
    expect(aside.getAttribute("data-info")).toBe("closed");
  });
});
