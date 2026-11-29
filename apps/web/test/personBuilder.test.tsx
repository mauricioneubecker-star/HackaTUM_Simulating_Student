// @vitest-environment jsdom-web
/** Picker person widgets (#208, D-CM91): disease dropdown, replay / live / unavailable plans, generate, start, adjust. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryPersonOption } from "@vip/shared";
import { FIXTURE_CASES } from "@vip/shared/testing";
import { ApiRequestError, type CaseLabApi } from "../src/api/client.js";
import { Picker } from "../src/components/Picker.js";
import { diseaseOfCase, planFor, type LabData } from "../src/components/PersonBuilder.js";

afterEach(cleanup);

const DISEASES = [
  { id: "angina-stable", label: "stable angina" },
  { id: "pneumonia-cap", label: "pneumonia" },
  { id: "t2dm-newonset", label: "type 2 diabetes" },
];
const DATA: LabData = { diseases: DISEASES, live: false };

/** Server verdicts for Frank (58): pneumonia needs 60+, t2dm is not generated yet, angina is his own. */
const FRANK_OPTIONS: CaseFactoryPersonOption[] = [
  { disease: "angina-stable", label: "stable angina", eligible: true, reasons: [], cached: false },
  { disease: "pneumonia-cap", label: "pneumonia", eligible: false, reasons: ["Frank Miller: pneumonia module: people aged 60 to 120, person is 58"], cached: false },
  { disease: "t2dm-newonset", label: "type 2 diabetes", eligible: true, reasons: [], cached: false },
];
/** Same, but t2dm already generated for Frank. */
const FRANK_CACHED = FRANK_OPTIONS.map((o) => (o.disease === "t2dm-newonset" ? { ...o, cached: true, caseId: "gen-keep-t2dm-newonset-angina-stable-001-p-downplayer-s7" } : o));

/**
 * Fake lab client (no network, no paid call).
 * @param live Whether the server reports live mode.
 * @param options Verdicts the server returns for any person.
 * @returns The client.
 */
function fakeLab(live = false, options: CaseFactoryPersonOption[] = FRANK_OPTIONS): CaseLabApi {
  return {
    getDiseases: vi.fn(async () => ({ diseases: DISEASES })),
    getCached: vi.fn(async () => ({ combos: [], ...(live ? { live: true } : {}) })),
    getPersonOptions: vi.fn(async (caseId: string, personaId: string) => ({ caseId, personaId, options })),
    generateForPerson: vi.fn(async (req) => ({
      caseId: `gen-keep-${req.disease}-angina-stable-001-p-downplayer-s7`,
      row: 1_234_567,
      mode: req.mode,
      explain: { row: 0, accepted: true, enriched: true, constraints: [], text: "" },
      auditRounds: [],
      warnings: [],
      card: { personaName: "Frank Miller", age: 58, sex: "male" as const, occupation: "Warendisponent", opener: "Hi", ice: [], review: "unreviewed" as const },
    })),
    generate: vi.fn(),
    play: vi.fn(async (caseId: string) => ({ caseId, personaIds: ["P-downplayer"], summary: { caseId, setting: "GP" as const, doorNote: "", review: "unreviewed" as const, personas: [] } })),
    getScript: vi.fn(async () => {
      throw new Error("no script");
    }),
    getVariantBases: vi.fn(async () => ({ presets: {}, options: { style: [], verbosity: [], disclosurePolicy: [] }, bases: [] })),
    createVariant: vi.fn(),
  } as unknown as CaseLabApi;
}

/**
 * Render the picker with the lab.
 * @param lab Lab client or undefined.
 * @returns The callbacks.
 */
function renderPicker(lab: CaseLabApi | undefined) {
  const onLabPlay = vi.fn();
  render(<Picker cases={FIXTURE_CASES} health={null} debug onDebugChange={() => {}} onStart={() => {}} lab={lab} onLabPlay={onLabPlay} />);
  return { onLabPlay };
}

describe("planning helpers", () => {
  it("derives the disease slug from an authored case id", () => {
    expect(diseaseOfCase("angina-stable-001")).toBe("angina-stable");
    expect(diseaseOfCase("migraine-noaura-001")).toBe("migraine-noaura");
  });

  it("plans authored, replay, live, ineligible and unavailable from the server's verdict", () => {
    const [own, pneumonia, t2dm] = FRANK_OPTIONS as [CaseFactoryPersonOption, CaseFactoryPersonOption, CaseFactoryPersonOption];
    expect(planFor("angina-stable", "angina-stable", own, false).kind).toBe("authored");
    expect(planFor("pneumonia-cap", "angina-stable", pneumonia, true)).toMatchObject({ kind: "ineligible", reasons: [expect.stringContaining("58")] });
    expect(planFor("t2dm-newonset", "angina-stable", { ...t2dm, cached: true }, false).kind).toBe("replay");
    expect(planFor("t2dm-newonset", "angina-stable", t2dm, false).kind).toBe("unavailable");
    expect(planFor("t2dm-newonset", "angina-stable", t2dm, true).kind).toBe("live");
    expect(planFor("t2dm-newonset", "angina-stable", undefined, true).kind).toBe("unavailable");
  });
});

describe("Picker person widgets", () => {
  it("shows no widget without the lab (student view)", () => {
    renderPicker(undefined);
    expect(screen.queryByLabelText(/Disease for/)).toBeNull();
  });

  it("defaults the dropdown to the person's current disease; the authored case stays the preset", async () => {
    renderPicker(fakeLab());
    const select = (await screen.findByLabelText("Disease for Frank Miller")) as HTMLSelectElement;
    expect(select.value).toBe("angina-stable");
    expect(screen.getAllByText(/Current case, the preset/).length).toBeGreaterThan(0);
  });

  it("disables an ineligible disease and shows the reason (the module's constraint on the authored person)", async () => {
    renderPicker(fakeLab());
    const select = await screen.findByLabelText("Disease for Frank Miller");
    const pneumonia = (await within(select).findByRole("option", { name: /pneumonia/ })) as HTMLOptionElement;
    expect(pneumonia.disabled).toBe(true);
    expect(pneumonia.textContent).toContain("not eligible");
    expect(await screen.findAllByText(/Frank Miller: pneumonia module: people aged 60 to 120, person is 58/)).not.toHaveLength(0);
  });

  it("disables an eligible disease that is not generated yet when live is off", async () => {
    renderPicker(fakeLab(false));
    const select = await screen.findByLabelText("Disease for Frank Miller");
    const t2dm = (await within(select).findByRole("option", { name: /type 2 diabetes/ })) as HTMLOptionElement;
    expect(t2dm.disabled).toBe(true);
    expect(t2dm.textContent).toContain("not prepared yet");
  });

  it("offers a not generated disease as live (paid) only when the server reports live", async () => {
    renderPicker(fakeLab(true));
    const select = await screen.findByLabelText("Disease for Frank Miller");
    const t2dm = (await within(select).findByRole("option", { name: /type 2 diabetes/ })) as HTMLOptionElement;
    expect(t2dm.disabled).toBe(false);
    expect(t2dm.textContent).toContain("live, paid");
  });

  it("keeps the person: generates with the authored case and persona (replay, never live, no dataset row), then Start plays it", async () => {
    const lab = fakeLab(false, FRANK_CACHED);
    const { onLabPlay } = renderPicker(lab);
    const select = await screen.findByLabelText("Disease for Frank Miller");
    await waitFor(() => expect((within(select).getByRole("option", { name: /type 2 diabetes/ }) as HTMLOptionElement).disabled).toBe(false));
    await userEvent.selectOptions(select, "t2dm-newonset");
    const widget = screen.getByLabelText("Build a case for Frank Miller");
    expect(within(widget).getByText(/Frank Miller stays the same person/)).toBeTruthy();
    await userEvent.click(within(widget).getByRole("button", { name: "Generate" }));
    expect(lab.generateForPerson).toHaveBeenCalledWith({ baseCaseId: expect.any(String), personaId: expect.stringMatching(/^P-/), disease: "t2dm-newonset", seed: 7, mode: "replay" });
    expect(lab.generate).not.toHaveBeenCalled();
    expect(lab.play).toHaveBeenCalledWith("gen-keep-t2dm-newonset-angina-stable-001-p-downplayer-s7");
    await userEvent.click(await within(widget).findByRole("button", { name: "Start" }));
    await waitFor(() => expect(onLabPlay).toHaveBeenCalledTimes(1));
    expect(onLabPlay.mock.calls[0]![0]).toBe("gen-keep-t2dm-newonset-angina-stable-001-p-downplayer-s7");
    expect(onLabPlay.mock.calls[0]![3]).toBe(false);
  });

  it("generates a not yet generated disease LIVE when the server is live, shows progress, then Start plays it (D-CM97)", async () => {
    const lab = fakeLab(true);
    let finish: () => void = () => {};
    const real = lab.generateForPerson as ReturnType<typeof vi.fn>;
    const impl = real.getMockImplementation() as (req: unknown) => unknown;
    real.mockImplementation((req: unknown) => new Promise((res) => (finish = () => res(impl(req)))));
    renderPicker(lab);
    const select = await screen.findByLabelText("Disease for Frank Miller");
    await waitFor(() => expect((within(select).getByRole("option", { name: /type 2 diabetes/ }) as HTMLOptionElement).disabled).toBe(false));
    await userEvent.selectOptions(select, "t2dm-newonset");
    const widget = screen.getByLabelText("Build a case for Frank Miller");
    await userEvent.click(within(widget).getByRole("button", { name: /Generate \(live, paid\)/ }));
    expect(lab.generateForPerson).toHaveBeenCalledWith(expect.objectContaining({ disease: "t2dm-newonset", mode: "live" }));
    expect(await within(widget).findByRole("status")).toBeTruthy();
    finish();
    expect(await within(widget).findByRole("button", { name: "Start" })).toBeTruthy();
  });

  it("shows an audit failure readably", async () => {
    const lab = fakeLab(true);
    (lab.generateForPerson as ReturnType<typeof vi.fn>).mockRejectedValue(new ApiRequestError(422, "Generation failed", "generation_failed", { message: "audit: opener contradicts F-onset" }));
    renderPicker(lab);
    const select = await screen.findByLabelText("Disease for Frank Miller");
    await waitFor(() => expect((within(select).getByRole("option", { name: /type 2 diabetes/ }) as HTMLOptionElement).disabled).toBe(false));
    await userEvent.selectOptions(select, "t2dm-newonset");
    await userEvent.click(within(screen.getByLabelText("Build a case for Frank Miller")).getByRole("button", { name: /Generate/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/did not pass its checks.*opener contradicts F-onset/);
  });

  it("opens the personality designer on the authored case without base pickers", async () => {
    const lab = fakeLab();
    renderPicker(lab);
    await screen.findByLabelText("Disease for Frank Miller");
    await userEvent.click(screen.getAllByRole("button", { name: "Adjust character" })[0]!);
    expect(await screen.findAllByRole("region", { name: "Personality designer" })).toHaveLength(1);
    expect(screen.queryByLabelText("Base case")).toBeNull();
  });
});
