// @vitest-environment jsdom-web
/** Picker integration of the Generate patient flow (#219): tile, recent list, and the footer Start following the selection (finding 4). */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryGenerateResponse, CaseFactoryPlayResponse, HealthResponse } from "@vip/shared";
import { FIXTURE_CASES } from "@vip/shared/testing";
import type { CaseLabApi } from "../src/api/client.js";
import { Picker } from "../src/components/Picker.js";
import { CATALOG, drawn } from "./support/generatePatient.js";

afterEach(cleanup);

const HEALTH: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true };
const GEN: CaseFactoryGenerateResponse = {
  caseId: "gen-angina-stable-r3-s7",
  row: 3,
  mode: "replay",
  explain: drawn().explain,
  auditRounds: [],
  warnings: [],
  card: { personaName: "Hans Keller", age: 73, sex: "male", opener: "My chest feels tight.", ice: [], review: "unreviewed" },
};
const PLAY = { caseId: "gen-angina-stable-r3-s7", personaIds: ["P-generated"], summary: { caseId: "gen-angina-stable-r3-s7" } } as unknown as CaseFactoryPlayResponse;

/**
 * Fake lab.
 * @param recent Recently generated cases in the catalog.
 * @returns The lab.
 */
function fakeLab(recent = CATALOG.recent): CaseLabApi {
  return {
    getCatalog: vi.fn(async () => ({ ...CATALOG, recent })),
    draw: vi.fn(async () => drawn()),
    generate: vi.fn(async () => GEN),
    generateForPerson: vi.fn(async () => GEN),
    play: vi.fn(async () => PLAY),
    getDiseases: vi.fn(async () => ({ diseases: [{ id: "pneumonia-cap", label: "pneumonia" }] })),
    getCached: vi.fn(async () => ({ combos: [] })),
    getPersonas: vi.fn(async () => ({ rows: [] })),
    getPersonOptions: vi.fn(async (caseId: string, personaId: string) => ({ caseId, personaId, options: [{ disease: "pneumonia-cap", label: "pneumonia", eligible: true, reasons: [], cached: true, caseId: "gen-keep-x" }] })),
    getScript: vi.fn(async () => { throw new Error("no script"); }),
  } as unknown as CaseLabApi;
}

/**
 * Render the picker in tutor view with a lab.
 * @param lab The lab.
 * @returns The start spies.
 */
function show(lab?: CaseLabApi) {
  const onStart = vi.fn();
  const onLabPlay = vi.fn();
  render(<Picker cases={FIXTURE_CASES} health={HEALTH} debug onDebugChange={vi.fn()} onStart={onStart} {...(lab ? { lab, onLabPlay } : {})} />);
  return { onStart, onLabPlay };
}

describe("Picker with the Generate patient tile (#219)", () => {
  it("shows the tile as the first card in tutor view with a lab, and not without one", () => {
    show(fakeLab());
    const tiles = document.querySelectorAll(".picker__cases > *");
    expect(tiles[0]!.textContent).toContain("Generate patient");
    cleanup();
    show();
    expect(screen.queryByText("Generate patient")).toBeNull();
  });

  it("opening the tile shows the panel; the footer Start waits for a generated patient and then starts it, not the authored case", async () => {
    const { onStart, onLabPlay } = show(fakeLab());
    fireEvent.click(screen.getByRole("button", { name: /Generate patient/ }));
    await screen.findByText(/73-year-old male/);
    expect(screen.getByText("Generate a patient first")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Start interview/, description: "" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("article", { name: "Generated patient" });
    expect(screen.getByText("Hans Keller · generated")).toBeTruthy();
    const footerStart = screen.getAllByRole("button", { name: /Start interview/ }).find((b) => b.className.includes("btn--large"))!;
    fireEvent.click(footerStart);
    expect(onLabPlay).toHaveBeenCalledWith("gen-angina-stable-r3-s7", "P-generated", PLAY.summary, false);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("lists recently generated patients; choosing one makes the footer Start play it", async () => {
    const { onStart, onLabPlay } = show(fakeLab([{ caseId: "gen-angina-stable-r3-s7", personaName: "Hans Keller", age: 73, sex: "male", disease: "stable angina", createdAt: "2026-11-29T10:00:00Z" }]));
    const list = await screen.findByRole("region", { name: "Recently generated" });
    fireEvent.click(list.querySelector("button")!);
    await screen.findByText("Hans Keller · generated");
    fireEvent.click(screen.getByRole("button", { name: /Start interview/ }));
    expect(onLabPlay).toHaveBeenCalledWith("gen-angina-stable-r3-s7", "P-generated", PLAY.summary, false);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("the recent list shows each patient's portrait, or initials without one", async () => {
    const face = drawn().appearance!.face;
    show(fakeLab([
      { caseId: "gen-a", personaName: "Hans Keller", age: 73, sex: "male", createdAt: "2026-11-29T10:00:00Z", appearance: { lookId: "look-m-70s-01", portrait: "looks/look-m-70s-01.webp", face, quality: "good" } },
      { caseId: "gen-b", personaName: "Anna Roth", age: 30, sex: "female", createdAt: "2026-11-29T09:00:00Z", appearance: { lookId: null, face, quality: "fallback" } },
    ]));
    const list = await screen.findByRole("region", { name: "Recently generated" });
    expect(list.querySelectorAll("img.look-portrait")).toHaveLength(1);
    expect(list.querySelector(".look-portrait--initials")?.textContent).toBe("A");
  });

  it("choosing an authored radio again hands the footer Start back to the authored case", async () => {
    const { onStart } = show(fakeLab([{ caseId: "gen-x", personaName: "Hans Keller", age: 73, sex: "male", createdAt: "2026-11-29T10:00:00Z" }]));
    fireEvent.click((await screen.findByRole("region", { name: "Recently generated" })).querySelector("button")!);
    await screen.findByText("Hans Keller · generated");
    fireEvent.click(screen.getByRole("radio", { name: /Linda Hoffmann/ }));
    fireEvent.click(screen.getByRole("button", { name: /Start interview/ }));
    expect(onStart).toHaveBeenCalledWith(FIXTURE_CASES[0]!.caseId, FIXTURE_CASES[0]!.personas[1]!.personaId);
  });

  it("finding 4: after a disease swap in the person widget the footer Start plays the swapped case, not the authored one", async () => {
    const { onStart, onLabPlay } = show(fakeLab());
    const select = await screen.findByLabelText("Disease for Frank Miller");
    // The person's options load asynchronously: the swap target is selectable only once its verdict is in.
    await waitFor(() => expect((screen.getByRole("option", { name: /pneumonia/ }) as HTMLOptionElement).disabled).toBe(false));
    fireEvent.change(select, { target: { value: "pneumonia-cap" } });
    fireEvent.click(await screen.findByRole("button", { name: "Generate" }));
    await screen.findByText("Hans Keller · generated");
    const footerStart = screen.getAllByRole("button", { name: /Start interview/ }).find((b) => b.className.includes("btn--large"))!;
    fireEvent.click(footerStart);
    expect(onLabPlay).toHaveBeenCalledWith("gen-angina-stable-r3-s7", "P-generated", PLAY.summary, false);
    expect(onStart).not.toHaveBeenCalled();
  });
});
