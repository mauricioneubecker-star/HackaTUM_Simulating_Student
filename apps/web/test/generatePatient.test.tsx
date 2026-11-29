// @vitest-environment jsdom-web
/** GeneratePatient panel (#219): preview, availability, two-click paid generation, result card, start buttons. Fakes only: no paid call. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryGenerateResponse, CaseFactoryPlayResponse } from "@vip/shared";
import { ApiRequestError, type CaseLabApi } from "../src/api/client.js";
import { GeneratePatient } from "../src/components/GeneratePatient.js";
import { CATALOG, drawn } from "./support/generatePatient.js";

afterEach(cleanup);

const GEN: CaseFactoryGenerateResponse = {
  caseId: "gen-angina-stable-r3-s7",
  row: 3,
  mode: "replay",
  explain: drawn().explain,
  auditRounds: [{ round: 1, model: "m", findings: [], previous: [] }],
  warnings: [],
  card: { personaName: "Hans Keller", age: 73, sex: "male", occupation: "retired", opener: "My chest feels tight.", ice: [{ type: "concern", text: "Is it my heart?" }], lie: { stated: "I never smoked.", caughtWhen: [] }, review: "unreviewed" },
};
const PLAY = { caseId: "gen-angina-stable-r3-s7", personaIds: ["P-generated"], summary: { caseId: "gen-angina-stable-r3-s7" } } as unknown as CaseFactoryPlayResponse;

/**
 * Fake lab with a draw answer and spies for the generate routes.
 * @param over Replacements.
 * @returns The lab.
 */
function fakeLab(over: Partial<CaseLabApi> = {}): CaseLabApi {
  return {
    getCatalog: vi.fn(async () => CATALOG),
    draw: vi.fn(async () => drawn()),
    generate: vi.fn(async () => GEN),
    generateForPerson: vi.fn(async () => GEN),
    play: vi.fn(async () => PLAY),
    ...over,
  } as unknown as CaseLabApi;
}

/**
 * Render and wait until the first draw is on screen.
 * @param lab The lab.
 * @param onPlay Start spy.
 * @returns Nothing.
 */
async function show(lab: CaseLabApi, onPlay = vi.fn()): Promise<void> {
  render(<GeneratePatient lab={lab} onPlay={onPlay} debounceMs={0} />);
  await screen.findByText(/73-year-old male/);
}

describe("GeneratePatient", () => {
  it("shows the drawn person, the radar with its scores, the salient lines and the availability", async () => {
    await show(fakeLab());
    expect(screen.getByRole("img", { name: /Openness 62.*Neuroticism 20/ })).toBeTruthy();
    expect(screen.getByText("Rather reserved.")).toBeTruthy();
    expect(document.querySelector("[data-availability='cached']")?.textContent).toMatch(/Free replay/);
    expect(screen.getByText(/1 pass, 0 warn, 0 reject/)).toBeTruthy();
  });

  it("a free generation is one click, goes through the generate route with the resolved recipe, and shows the result card", async () => {
    const lab = fakeLab();
    await show(lab);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("article", { name: "Generated patient" });
    expect(lab.generate).toHaveBeenCalledWith({ disease: "angina-stable", row: 3, seed: 7, mode: "replay" });
    expect(lab.play).toHaveBeenCalledWith("gen-angina-stable-r3-s7");
    expect(screen.getByText("unreviewed, AI-audited")).toBeTruthy();
    expect(screen.getByText("free replay")).toBeTruthy();
  });

  it("a paid generation needs a second explicit click that shows the estimate and the remaining budget; nothing is called before", async () => {
    const lab = fakeLab({ draw: vi.fn(async () => drawn({ availability: "live", estimateUsd: 0.02 })) });
    await show(lab);
    fireEvent.click(screen.getByRole("button", { name: /Generate \(live, paid\)/ }));
    const confirm = await screen.findByRole("group", { name: "Confirm paid generation" });
    expect(confirm.textContent).toMatch(/about \$0\.02/);
    expect(confirm.textContent).toMatch(/\$0\.80/);
    expect(lab.generate).not.toHaveBeenCalled();
    expect(screen.queryByText(/don't ask again/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Confirm and pay/ }));
    await screen.findByRole("article", { name: "Generated patient" });
    expect(lab.generate).toHaveBeenCalledWith(expect.objectContaining({ mode: "live" }));
    expect(lab.generate).toHaveBeenCalledTimes(1);
  });

  it("Cancel backs out of the paid confirmation without a call", async () => {
    const lab = fakeLab({ draw: vi.fn(async () => drawn({ availability: "live", estimateUsd: 0.02 })) });
    await show(lab);
    fireEvent.click(screen.getByRole("button", { name: /Generate \(live, paid\)/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Confirm paid generation" })).toBeNull();
    expect(lab.generate).not.toHaveBeenCalled();
  });

  it.each([["rejected", /Rejected/], ["live_disabled", /live generation is off/], ["budget_exceeded", /Over budget/]] as const)("%s: badge says why and Generate is disabled", async (availability, text) => {
    await show(fakeLab({ draw: vi.fn(async () => drawn({ availability, estimateUsd: 0.02 })) }));
    expect(document.querySelector(`[data-availability='${availability}']`)?.textContent).toMatch(text);
    expect((screen.getByRole("button", { name: "Generate" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("a kept person is generated through generate-for-person", async () => {
    const lab = fakeLab({
      draw: vi.fn(async () => drawn({ recipe: { seed: 7, disease: "angina-stable", person: { kind: "keep", caseId: "angina-stable-001", personaId: "P-frank" }, personality: { kind: "drawn" }, code: "k" }, person: { kind: "keep", name: "Frank Miller", age: 58, sex: "male" } })),
    });
    render(<GeneratePatient lab={lab} onPlay={vi.fn()} debounceMs={0} />);
    await screen.findByText(/Frank Miller, 58, male/);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("article", { name: "Generated patient" });
    expect(lab.generateForPerson).toHaveBeenCalledWith({ baseCaseId: "angina-stable-001", personaId: "P-frank", disease: "angina-stable", seed: 7, mode: "replay" });
  });

  it("a pinned personality is sent with the generate request", async () => {
    const lab = fakeLab({ draw: vi.fn(async () => drawn({ recipe: { ...drawn().recipe, personality: { kind: "preset", preset: "chatty" } } })) });
    await show(lab);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("article", { name: "Generated patient" });
    expect(lab.generate).toHaveBeenCalledWith(expect.objectContaining({ personality: { kind: "preset", preset: "chatty" } }));
  });

  it("spoilers stay behind a closed disclosure; Start interview and Start as student call onPlay", async () => {
    const onPlay = vi.fn();
    await show(fakeLab(), onPlay);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("article", { name: "Generated patient" });
    const details = document.querySelector("details.gen__spoilers") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByText(/Show opener, ICE and the lie/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start interview" }));
    expect(onPlay).toHaveBeenLastCalledWith("gen-angina-stable-r3-s7", "P-generated", PLAY.summary, false);
    fireEvent.click(screen.getByRole("button", { name: "Start as student" }));
    expect(onPlay).toHaveBeenLastCalledWith("gen-angina-stable-r3-s7", "P-generated", PLAY.summary, true);
  });

  it("a failed generation shows the server's reason with the remedy for a budget stop", async () => {
    const lab = fakeLab({ generate: vi.fn(async () => { throw new ApiRequestError(402, "x", "budget_exceeded", { message: "Spent $0.99 of $1." }); }) });
    await show(lab);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Spent \$0\.99.*free \(cached\) patient/);
  });

  it("lists the people skipped by the draw", async () => {
    await show(fakeLab({ draw: vi.fn(async () => drawn({ attempts: [{ row: 0, age: 58, sex: "male", reasons: ["too young"] }, { row: 4, age: 52, sex: "male", reasons: ["too young"] }] })) }));
    expect(screen.getByText(/2 people did not fit this disease and were skipped/)).toBeTruthy();
  });

  it("shows the catalog error", async () => {
    render(<GeneratePatient lab={fakeLab({ getCatalog: vi.fn(async () => { throw new ApiRequestError(0, "offline"); }) })} onPlay={vi.fn()} debounceMs={0} />);
    expect((await screen.findByRole("alert")).textContent).toBe("offline");
  });

  it("shows the drawn look's portrait in the preview and the result card, from the neutral looks/ path", async () => {
    await show(fakeLab());
    const preview = document.querySelector(".gen__drawn img.look-portrait") as HTMLImageElement;
    expect(preview.getAttribute("src")).toMatch(/looks\/look-m-70s-01\.webp$/);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("article", { name: "Generated patient" });
    expect(document.querySelector(".gen__result img.look-portrait")?.getAttribute("src")).toMatch(/looks\/look-m-70s-01\.webp$/);
    expect(document.body.innerHTML).not.toMatch(/personas\//);
  });

  it("a fallback look (no portrait) shows initials instead of an image", async () => {
    render(<GeneratePatient lab={fakeLab({ draw: vi.fn(async () => drawn({ person: { kind: "keep", name: "Frank Miller", age: 58, sex: "male" }, appearance: { lookId: null, face: drawn().appearance!.face, quality: "fallback" } })) })} onPlay={vi.fn()} debounceMs={0} />);
    await screen.findByText(/Frank Miller, 58/);
    expect(document.querySelector(".gen__drawn img")).toBeNull();
    expect(document.querySelector(".gen__drawn .look-portrait--initials")?.textContent).toBe("F");
  });
});
