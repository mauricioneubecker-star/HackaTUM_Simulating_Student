// @vitest-environment jsdom-web
/** Picker person widgets (#208, D-CM91): disease dropdown, replay / live / unavailable plans, generate, start, adjust. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryPersonaRow } from "@vip/shared";
import { FIXTURE_CASES } from "@vip/shared/testing";
import type { CaseLabApi } from "../src/api/client.js";
import { Picker } from "../src/components/Picker.js";
import { diseaseOfCase, nearestRow, planFor, type LabData } from "../src/components/PersonBuilder.js";

afterEach(cleanup);

const ROWS: CaseFactoryPersonaRow[] = [
  { index: 0, age: 58, sex: "male", occupation: "Warendisponent", place: "Warendorf", household: "x" },
  { index: 1, age: 17, sex: "female", occupation: "Schueler", place: "Hamm", household: "x" },
  { index: 2, age: 61, sex: "female", occupation: "Lehrerin", place: "Soest", household: "x" },
  { index: 3, age: 30, sex: "male", occupation: "Koch", place: "Hamm", household: "x" },
];
const DISEASES = [
  { id: "angina-stable", label: "stable angina" },
  { id: "pneumonia-cap", label: "pneumonia" },
  { id: "t2dm", label: "type 2 diabetes" },
];
const COMBOS = [
  { disease: "pneumonia-cap", row: 2, seed: 7, caseId: "gen-pneumonia-cap-r2-s7" },
  { disease: "pneumonia-cap", row: 3, seed: 7, caseId: "gen-pneumonia-cap-r3-s7" },
];
const DATA: LabData = { diseases: DISEASES, rows: ROWS, combos: COMBOS, live: false };

/**
 * Fake lab client (no network, no paid call).
 * @param live Whether the server reports live mode.
 * @returns The client.
 */
function fakeLab(live = false): CaseLabApi {
  return {
    getDiseases: vi.fn(async () => ({ diseases: DISEASES })),
    getPersonas: vi.fn(async () => ({ rows: ROWS })),
    getCached: vi.fn(async () => ({ combos: COMBOS, ...(live ? { live: true } : {}) })),
    generate: vi.fn(async (req) => ({
      caseId: `gen-${req.disease}-r${req.row}-s7`,
      row: req.row ?? 0,
      mode: req.mode,
      explain: { row: 0, accepted: true, enriched: true, constraints: [], text: "" },
      auditRounds: [],
      warnings: [],
      card: { personaName: "Karla Roth", age: 61, sex: "female" as const, occupation: "Lehrerin", opener: "Hi", ice: [], review: "unreviewed" as const },
    })),
    play: vi.fn(async (caseId: string) => ({ caseId, personaIds: ["P-gen"], summary: { caseId, setting: "GP" as const, doorNote: "", review: "unreviewed" as const, personas: [] } })),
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

  it("picks the nearest row: same sex first, then the smallest age gap", () => {
    expect(nearestRow({ age: 58, sex: "male" }, ROWS)?.index).toBe(0);
    expect(nearestRow({ age: 58, sex: "female" }, ROWS)?.index).toBe(2);
    expect(nearestRow({ age: 58, sex: "female" }, ROWS, new Set([1, 3]))?.index).toBe(1);
    expect(nearestRow({ age: 58, sex: "male" }, ROWS, new Set())).toBeUndefined();
  });

  it("plans authored, replay, live and unavailable", () => {
    const p = { age: 58, sex: "male" as const };
    expect(planFor("angina-stable", "angina-stable", p, DATA).kind).toBe("authored");
    expect(planFor("pneumonia-cap", "angina-stable", p, DATA)).toMatchObject({ kind: "replay", row: { index: 3 } });
    expect(planFor("t2dm", "angina-stable", p, DATA).kind).toBe("unavailable");
    expect(planFor("t2dm", "angina-stable", p, { ...DATA, live: true })).toMatchObject({ kind: "live", row: { index: 0 }, seed: 7 });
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

  it("disables a disease that is not cached with a reason when live is off", async () => {
    renderPicker(fakeLab(false));
    const select = await screen.findByLabelText("Disease for Frank Miller");
    const t2dm = within(select).getByRole("option", { name: /type 2 diabetes/ }) as HTMLOptionElement;
    expect(t2dm.disabled).toBe(true);
    expect(t2dm.textContent).toContain("not prepared yet");
  });

  it("offers a not cached disease as live (paid) only when the server reports live", async () => {
    renderPicker(fakeLab(true));
    const select = await screen.findByLabelText("Disease for Frank Miller");
    const t2dm = within(select).getByRole("option", { name: /type 2 diabetes/ }) as HTMLOptionElement;
    expect(t2dm.disabled).toBe(false);
    expect(t2dm.textContent).toContain("live, paid");
  });

  it("generates a cached disease through replay (never live), then Start plays it", async () => {
    const lab = fakeLab(false);
    const { onLabPlay } = renderPicker(lab);
    const select = await screen.findByLabelText("Disease for Frank Miller");
    await userEvent.selectOptions(select, "pneumonia-cap");
    const widget = screen.getByLabelText("Build a case for Frank Miller");
    await userEvent.click(within(widget).getByRole("button", { name: "Generate" }));
    expect(lab.generate).toHaveBeenCalledWith({ disease: "pneumonia-cap", row: 3, seed: 7, mode: "replay" });
    expect(lab.play).toHaveBeenCalledWith("gen-pneumonia-cap-r3-s7");
    await userEvent.click(await within(widget).findByRole("button", { name: "Start" }));
    await waitFor(() => expect(onLabPlay).toHaveBeenCalledTimes(1));
    expect(onLabPlay.mock.calls[0]![0]).toBe("gen-pneumonia-cap-r3-s7");
    expect(onLabPlay.mock.calls[0]![1]).toBe("P-gen");
    expect(onLabPlay.mock.calls[0]![3]).toBe(false);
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
