// @vitest-environment jsdom-web
/** Personality designer panel of the Case lab (#203). */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryVariantBasesResponse, CaseFactoryVariantResponse } from "@vip/shared";
import { PersonalityDesigner, salientLines } from "../src/components/PersonalityDesigner.js";
import { ApiRequestError, type CaseLabApi } from "../src/api/client.js";

const BEHAVIOUR = { style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.5 } as const;
const BASES: CaseFactoryVariantBasesResponse = {
  options: { style: ["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"], verbosity: ["terse", "average", "chatty"], disclosurePolicy: ["open", "guarded", "minimising", "concealing"] },
  bases: [
    { caseId: "angina-stable-001", setting: "GP", personas: [{ personaId: "P-a", name: "Frank Miller", age: 58, sex: "male", personality: { ocean: { O: 50, C: 50, E: 50, A: 50, N: 50 }, behaviour: BEHAVIOUR, salient: [] } }] },
    { caseId: "pneumonia-cap-001", setting: "GP", personas: [{ personaId: "P-b", name: "Anna Weber", age: 40, sex: "female", personality: { ocean: { O: 50, C: 50, E: 50, A: 50, N: 70 }, behaviour: { ...BEHAVIOUR, style: "anxious" }, salient: [] } }] },
  ],
  presets: {
    neutral: { label: "Neutral", hint: "", behaviour: BEHAVIOUR, ocean: { O: 50, C: 50, E: 50, A: 50, N: 50 } },
    overanxious: { label: "Overanxious", hint: "", behaviour: { style: "anxious", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.4 }, ocean: { O: 45, C: 55, E: 55, A: 55, N: 75 } },
    distrustful: { label: "Distrustful", hint: "", behaviour: { style: "distrustful", verbosity: "terse", disclosurePolicy: "guarded", rapportStart: 0.2 }, ocean: { O: 42, C: 55, E: 40, A: 25, N: 58 } },
    stoic_minimiser: { label: "Stoic minimiser", hint: "", behaviour: BEHAVIOUR, ocean: { O: 40, C: 55, E: 40, A: 50, N: 28 } },
    chatty: { label: "Chatty", hint: "", behaviour: { style: "verbose", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.6 }, ocean: { O: 60, C: 38, E: 75, A: 62, N: 50 } },
    impatient: { label: "Impatient", hint: "", behaviour: BEHAVIOUR, ocean: { O: 48, C: 42, E: 58, A: 30, N: 55 } },
    withdrawn: { label: "Withdrawn", hint: "", behaviour: BEHAVIOUR, ocean: { O: 45, C: 50, E: 25, A: 50, N: 62 } },
  },
};

afterEach(cleanup);

/**
 * @param over Replacements.
 * @returns A lab client with only the designer calls.
 */
function fakeLab(over: Partial<CaseLabApi> = {}): CaseLabApi {
  return {
    getVariantBases: vi.fn(async () => BASES),
    createVariant: vi.fn(async (req): Promise<CaseFactoryVariantResponse> => ({
      caseId: "gen-var-x-1234abcd",
      baseCaseId: req.caseId,
      personaIds: [req.personaId],
      summary: { caseId: "gen-var-x-1234abcd", setting: "GP", doorNote: "", review: "unreviewed", personas: [] },
      personality: { behaviour: BEHAVIOUR, salient: [] },
    })),
    ...over,
  } as unknown as CaseLabApi;
}

describe("salientLines", () => {
  it("mirrors the engine threshold: |T-50| >= 12, strongest first, at most three", () => {
    expect(salientLines({ O: 50, C: 50, E: 50, A: 50, N: 61 })).toEqual([]);
    expect(salientLines({ O: 50, C: 50, E: 50, A: 50, N: 62 })).toEqual(["you worry easily and ask for reassurance"]);
    expect(salientLines({ O: 20, C: 25, E: 30, A: 35, N: 40 })).toHaveLength(3);
    expect(salientLines({ O: 50, C: 50, E: 30, A: 50, N: 80 })[0]).toContain("worry");
  });
});

describe("PersonalityDesigner", () => {
  it("starts from the first case and persona and shows no traits for a flat profile", async () => {
    render(<PersonalityDesigner lab={fakeLab()} onPlay={vi.fn()} />);
    expect(await screen.findByRole("option", { name: /Frank Miller/ })).toBeTruthy();
    expect(screen.getByText(/No trait stands out/)).toBeTruthy();
    expect(screen.getAllByRole("slider").map((s) => s.getAttribute("aria-label"))).toEqual(["Openness", "Conscientiousness", "Extraversion", "Agreeableness", "Neuroticism", "Rapport at the start"]);
  });

  it("a preset chip fills sliders and the live preview, and is sent by name", async () => {
    const lab = fakeLab();
    const onPlay = vi.fn();
    render(<PersonalityDesigner lab={lab} onPlay={onPlay} />);
    await screen.findByRole("option", { name: /Frank Miller/ });
    await userEvent.click(screen.getByRole("button", { name: "Distrustful" }));
    expect((screen.getByLabelText("Agreeableness") as HTMLInputElement).value).toBe("25");
    expect(screen.getByText(/you push back on advice/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Create & play" }));
    expect(lab.createVariant).toHaveBeenCalledWith({ caseId: "angina-stable-001", personaId: "P-a", preset: "distrustful" });
    await vi.waitFor(() => expect(onPlay).toHaveBeenCalledWith("gen-var-x-1234abcd", "P-a", expect.anything(), false));
  });

  it("an edited slider sends the explicit values and Play as student plays with the tutor view off", async () => {
    const lab = fakeLab();
    const onPlay = vi.fn();
    render(<PersonalityDesigner lab={lab} onPlay={onPlay} />);
    await screen.findByRole("option", { name: /Frank Miller/ });
    await userEvent.click(screen.getByRole("button", { name: "Chatty" }));
    fireEvent.change(screen.getByLabelText("Neuroticism"), { target: { value: "75" } });
    expect(screen.getByText(/you worry easily/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Play as student" }));
    const req = (lab.createVariant as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(req.preset).toBeUndefined();
    expect(req.ocean).toMatchObject({ E: 75, N: 75 });
    expect(req.behaviour).toMatchObject({ style: "verbose" });
    await vi.waitFor(() => expect(onPlay).toHaveBeenCalledWith("gen-var-x-1234abcd", "P-a", expect.anything(), true));
  });

  it("switching the base case loads that persona's authored personality", async () => {
    render(<PersonalityDesigner lab={fakeLab()} onPlay={vi.fn()} />);
    await screen.findByRole("option", { name: /Frank Miller/ });
    await userEvent.selectOptions(screen.getByLabelText("Base case"), "pneumonia-cap-001");
    expect((screen.getByLabelText("Neuroticism") as HTMLInputElement).value).toBe("70");
    expect((screen.getByLabelText("Style") as HTMLSelectElement).value).toBe("anxious");
  });

  it("shows the server's error", async () => {
    const lab = fakeLab({ createVariant: vi.fn(async () => { throw new ApiRequestError(422, "bad", "variant_invalid", { message: "R6 failed" }); }) });
    render(<PersonalityDesigner lab={lab} onPlay={vi.fn()} />);
    await screen.findByRole("option", { name: /Frank Miller/ });
    await userEvent.click(screen.getByRole("button", { name: "Create & play" }));
    expect((await screen.findByRole("alert")).textContent).toContain("R6 failed");
  });
});

describe("Adjust character on a generated case (#219, finding 5)", () => {
  const GEN_VIEW = { ocean: { O: 33, C: 66, E: 28, A: 71, N: 77 }, behaviour: { style: "anxious", verbosity: "chatty", disclosurePolicy: "guarded", rapportStart: 0.35 }, salient: [] } as const;
  const playFor = (personalities: unknown) => vi.fn(async () => ({ caseId: "gen-angina-stable-r3-s7", personaIds: ["P-generated"], summary: {}, personalities }));

  it("loads the generated persona's real OCEAN and behaviour instead of neutral sliders, and sends them on Create", async () => {
    const lab = fakeLab({ play: playFor({ "P-generated": GEN_VIEW }) as unknown as CaseLabApi["play"] });
    render(<PersonalityDesigner lab={lab} onPlay={vi.fn()} target={{ caseId: "gen-angina-stable-r3-s7", personaId: "P-generated" }} />);
    await vi.waitFor(() => expect((screen.getByLabelText("Neuroticism") as HTMLInputElement).value).toBe("77"));
    expect((screen.getByLabelText("Openness") as HTMLInputElement).value).toBe("33");
    expect((screen.getByLabelText("Style") as HTMLSelectElement).value).toBe("anxious");
    expect(lab.play).toHaveBeenCalledWith("gen-angina-stable-r3-s7");
    await userEvent.click(screen.getByRole("button", { name: "Create & play" }));
    expect(lab.createVariant).toHaveBeenCalledWith({ caseId: "gen-angina-stable-r3-s7", personaId: "P-generated", ocean: GEN_VIEW.ocean, behaviour: GEN_VIEW.behaviour });
  });

  it("keeps Create disabled until the personality is loaded, and never falls back to neutral when it cannot be", async () => {
    let release!: (v: unknown) => void;
    const slow = vi.fn(() => new Promise((r) => { release = r; })) as unknown as CaseLabApi["play"];
    const { unmount } = render(<PersonalityDesigner lab={fakeLab({ play: slow })} onPlay={vi.fn()} target={{ caseId: "gen-x", personaId: "P-generated" }} />);
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    expect((screen.getByRole("button", { name: "Create & play" }) as HTMLButtonElement).disabled).toBe(true);
    release({ caseId: "gen-x", personaIds: ["P-generated"], summary: {}, personalities: { "P-generated": GEN_VIEW } });
    await vi.waitFor(() => expect((screen.getByRole("button", { name: "Create & play" }) as HTMLButtonElement).disabled).toBe(false));
    unmount();

    const lab = fakeLab({ play: playFor(undefined) as unknown as CaseLabApi["play"] });
    render(<PersonalityDesigner lab={lab} onPlay={vi.fn()} target={{ caseId: "gen-x", personaId: "P-generated" }} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be loaded/);
    expect((screen.getByRole("button", { name: "Create & play" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
