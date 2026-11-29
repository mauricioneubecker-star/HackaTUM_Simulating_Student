// @vitest-environment jsdom-web
/** Case lab page (#142, D-MN5): nav gate, explain panel, generate result card, Play starts a normal text session. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryGenerateResponse, CaseFactoryPlayResponse, CaseFactoryVariantBasesResponse, HealthResponse, ScriptedStudent } from "@vip/shared";
import { FIXTURE_CASES, FIXTURE_TEXT_OPEN_TURN } from "@vip/shared/testing";
import { App } from "../src/App.js";
import { checkSummary, checkTitle } from "../src/components/CaseLab.js";
import { ApiRequestError, type ApiClient, type CaseLabApi } from "../src/api/client.js";

const HEALTH_LAB: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true, caseFactory: true };

const GENERATED: CaseFactoryGenerateResponse = {
  caseId: "gen-angina-stable-r0-s7",
  row: 0,
  mode: "replay",
  explain: { row: 0, accepted: true, enriched: true, constraints: [], text: "" },
  auditRounds: [
    { round: 0, model: "gpt-x", findings: [{ id: "A1", area: "medical", originalSeverity: "error", severity: "warn", message: "Quote not found", demoted: "quote not in source" }], previous: [] },
    { round: 1, model: "gpt-x", findings: [], previous: [{ id: "A1", status: "fixed", note: "reworded" }] },
  ],
  warnings: ["W-lint: something small"],
  card: {
    personaName: "Thomas Hartmann",
    age: 58,
    sex: "male",
    occupation: "Warendisponent",
    opener: "It's this tight feeling in my chest.",
    ice: [
      { type: "idea", text: "I wondered if it could be my heart." },
      { type: "concern", text: "I worry it gets worse." },
      { type: "expectation", text: "I want to know what to do." },
    ],
    lie: { stated: "Now and then.", caughtWhen: ["follow_up:smoking"] },
    review: "unreviewed",
  },
};

const PLAY: CaseFactoryPlayResponse = {
  caseId: GENERATED.caseId,
  personaIds: ["P-generated"],
  summary: { caseId: GENERATED.caseId, setting: "GP", doorNote: "58-year-old with chest tightness", review: "unreviewed", personas: [{ personaId: "P-generated", name: "Thomas Hartmann", age: 58, sex: "male", style: "withdrawn" }] },
};

export const SCRIPT: ScriptedStudent = {
  caseId: "angina-stable-001",
  personaId: "P-frank",
  lines: [
    { n: 1, text: "Hi, I'm Alex. What brings you in today?", purpose: "free release", targets: ["F-pain"] },
    { n: 2, text: "Does anything help it?", purpose: "key fact" },
    { n: 3, text: "Thank you, that's all for now.", purpose: "closing" },
  ],
};

export const VARIANT_BASES: CaseFactoryVariantBasesResponse = {
  options: { style: ["neutral"], verbosity: ["average"], disclosurePolicy: ["open"] },
  bases: [
    {
      caseId: "angina-stable-001",
      setting: "GP",
      personas: [{ personaId: "P-frank", name: "Frank Miller", age: 58, sex: "male", personality: { ocean: { O: 50, C: 50, E: 50, A: 50, N: 50 }, behaviour: { style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.5 }, salient: [] } }],
    },
  ],
  presets: {
    neutral: { label: "Neutral", hint: "", behaviour: { style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.5 }, ocean: { O: 50, C: 50, E: 50, A: 50, N: 50 } },
    overanxious: { label: "Overanxious", hint: "", behaviour: { style: "anxious", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.4 }, ocean: { O: 45, C: 55, E: 55, A: 55, N: 75 } },
    distrustful: { label: "Distrustful", hint: "", behaviour: { style: "distrustful", verbosity: "terse", disclosurePolicy: "guarded", rapportStart: 0.2 }, ocean: { O: 42, C: 55, E: 40, A: 25, N: 58 } },
    stoic_minimiser: { label: "Stoic minimiser", hint: "", behaviour: { style: "stoic_minimiser", verbosity: "terse", disclosurePolicy: "minimising", rapportStart: 0.4 }, ocean: { O: 40, C: 55, E: 40, A: 50, N: 28 } },
    chatty: { label: "Chatty", hint: "", behaviour: { style: "verbose", verbosity: "chatty", disclosurePolicy: "open", rapportStart: 0.6 }, ocean: { O: 60, C: 38, E: 75, A: 62, N: 50 } },
    impatient: { label: "Impatient", hint: "", behaviour: { style: "impatient", verbosity: "terse", disclosurePolicy: "guarded", rapportStart: 0.3 }, ocean: { O: 48, C: 42, E: 58, A: 30, N: 55 } },
    withdrawn: { label: "Withdrawn", hint: "", behaviour: { style: "withdrawn", verbosity: "terse", disclosurePolicy: "concealing", rapportStart: 0.3 }, ocean: { O: 45, C: 50, E: 25, A: 50, N: 62 } },
  },
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * Fake Case lab client.
 * @param over Replacements.
 * @returns The lab client.
 */
function fakeLab(over: Partial<CaseLabApi> = {}): CaseLabApi {
  return {
    getDiseases: vi.fn(async () => ({ diseases: [{ id: "angina-stable", label: "stable angina pectoris" }] })),
    getPersonOptions: vi.fn(async () => ({ caseId: "", personaId: "P-x" as const, options: [] })),
    generateForPerson: vi.fn(),
    getPersonas: vi.fn(async () => ({ rows: [{ index: 0, age: 58, sex: "male" as const, occupation: "Warendisponent", place: "Warendorf, NRW", household: "Paare mit Kind(ern)" }, { index: 2, age: 61, sex: "female" as const, occupation: "Lehrerin", place: "Soest, NRW", household: "Alleinlebend" }, { index: 1, age: 17, sex: "female" as const, occupation: "Schueler", place: "Hamm, NRW", household: "Paare mit Kind(ern)" }] })),
    explain: vi.fn(async (req) => ({
      row: req.row ?? 3,
      accepted: req.row !== 1,
      enriched: true,
      constraints: [
        { id: "C-adult-minimum", status: req.row === 1 ? ("reject" as const) : ("pass" as const), message: "person is 58 (hard) → ok" },
        { id: "timeline.smoking.packyears", status: "warn" as const, message: "row 0: man, 20 a day for 30 years [30 pack-years is plausible] → warn", suggestion: "check" },
      ],
      text: "",
    })),
    getCatalog: vi.fn(async () => { throw new Error("getCatalog not faked"); }),
    draw: vi.fn(async () => { throw new Error("draw not faked"); }),
    getVariantBases: vi.fn(async () => VARIANT_BASES),
    createVariant: vi.fn(async (req) => ({ ...PLAY, caseId: "gen-var-angina-stable-001-abcd1234", baseCaseId: req.caseId, personality: VARIANT_BASES.bases[0]!.personas[0]!.personality })),
    getCached: vi.fn(async () => ({
      combos: [
        { disease: "angina-stable", row: 0, seed: 7, caseId: "gen-angina-stable-r0-s7" },
        { disease: "angina-stable", row: 2, seed: 7, caseId: "gen-angina-stable-r2-s7" },
      ],
    })),
    generate: vi.fn(async () => GENERATED),
    play: vi.fn(async () => PLAY),
    getScript: vi.fn(async (caseId, personaId) => ({ ...SCRIPT, caseId, personaId })),
    ...over,
  };
}

/**
 * Fake ApiClient with the lab.
 * @param lab Lab client (or none).
 * @param health Health answer.
 * @returns Client.
 */
function fakeApi(lab: CaseLabApi | undefined, health: HealthResponse = HEALTH_LAB): ApiClient {
  return {
    getHealth: vi.fn(async () => health),
    getCases: vi.fn(async () => FIXTURE_CASES),
    createSession: vi.fn(async () => ({ mode: "text" as const, sessionId: "s1" })),
    streamTurn: vi.fn(async (_id, _req, onEvent) => {
      for (const e of FIXTURE_TEXT_OPEN_TURN) onEvent(e);
    }),
    endSession: vi.fn(async () => {}),
    setSessionDebug: vi.fn(async (_id: string, debug: boolean) => ({ debug })),
    getScore: vi.fn(async () => ({ pending: true as const })),
    order: vi.fn(),
    ...(lab ? { caseLab: lab } : {}),
  } as unknown as ApiClient;
}

/**
 * Render the app and wait for the picker; tutor view on (the toggle is remembered in localStorage).
 * @param api Client.
 * @param tutor Whether tutor view is on.
 * @returns Nothing.
 */
async function renderApp(api: ApiClient, tutor = true): Promise<void> {
  if (tutor) localStorage.setItem("vip.debug", "1");
  window.history.pushState({}, "", "/?lab=1"); // the page's nav entry is a fallback since #208
  render(<App api={api} />);
  await screen.findByRole("radio", { name: /Frank Miller/ });
}

describe("Case lab navigation gate", () => {
  it("is hidden without the server flag, without a lab client and in student view", async () => {
    await renderApp(fakeApi(fakeLab(), { ...HEALTH_LAB, caseFactory: undefined }));
    expect(screen.queryByRole("button", { name: /case lab/i })).toBeNull();
    cleanup();
    await renderApp(fakeApi(undefined));
    expect(screen.queryByRole("button", { name: /case lab/i })).toBeNull();
    cleanup();
    localStorage.clear();
    await renderApp(fakeApi(fakeLab()), false);
    expect(screen.queryByRole("button", { name: /case lab/i })).toBeNull();
  });
});

describe("Case lab page", () => {
  it("shows the flag-gated nav entry, explains, generates, shows the card and plays", async () => {
    const lab = fakeLab();
    const api = fakeApi(lab);
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));

    // explain panel: colour-coded constraints with reasons
    const checks = await screen.findByRole("region", { name: "Constraint checks" });
    expect(within(checks).getByText("Adult (18+)")).toBeTruthy();
    expect(within(checks).getByText("Pack-years")).toBeTruthy();
    expect(within(checks).getByText(/2 checks: 1 pass · 1 warn · 0 reject → possible/)).toBeTruthy();
    expect(within(checks).getByText("30 pack-years is plausible")).toBeTruthy();
    // warnings stay open, the passed checks fold away behind one toggle
    expect(within(checks).getByText("Show the 1 passed checks")).toBeTruthy();
    expect(checks.querySelectorAll("details.lab__check-details")).toHaveLength(2);
    expect(checks.querySelector(".score--good")).toBeTruthy();
    expect(checks.querySelector(".score--mid")).toBeTruthy();
    expect(lab.explain).toHaveBeenLastCalledWith({ disease: "angina-stable", row: 0, seed: 7 });

    // a rejected row blocks Generate
    await userEvent.selectOptions(screen.getByLabelText("Persona row"), "1");
    expect(await screen.findByText(/→ rejected/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /generate/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector(".score--bad")).toBeTruthy();

    // seeded random sends row null
    await userEvent.selectOptions(screen.getByLabelText("Persona row"), "random");
    expect(lab.explain).toHaveBeenLastCalledWith({ disease: "angina-stable", row: null, seed: 7 });
    await userEvent.selectOptions(screen.getByLabelText("Persona row"), "0");

    const gen = screen.getByRole("button", { name: "Generate (replay, free)" });
    await userEvent.click(gen);
    expect(lab.generate).toHaveBeenCalledWith({ disease: "angina-stable", row: 0, seed: 7, mode: "replay" });
    const card = await screen.findByRole("article", { name: "Case card" });
    expect(within(card).getByText("Thomas Hartmann")).toBeTruthy();
    expect(within(card).getByText("unreviewed")).toBeTruthy();
    expect(within(card).getByText(/tight feeling in my chest/)).toBeTruthy();
    expect(within(card).getByText(/I wondered if it could be my heart/)).toBeTruthy();
    expect(within(card).getByText(/Now and then/)).toBeTruthy();

    // steps are collapsed and show audit rounds, a demoted finding and the fixed verdict
    const details = document.querySelector("details.lab__steps") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("Round 0");
    expect(details.textContent).toContain("demoted from error");
    expect(details.textContent).toContain("fixed");

    // Play: normal text session with the generated case; the picker list never had it
    await userEvent.click(within(card).getByRole("button", { name: "Play this case" }));
    expect(lab.play).toHaveBeenCalledWith("gen-angina-stable-r0-s7");
    expect(await screen.findByRole("heading", { name: "Patient Interview" })).toBeTruthy();
    expect(api.createSession).toHaveBeenCalledWith({ caseId: "gen-angina-stable-r0-s7", personaId: "P-generated", mode: "text", debug: true });
  });

  it("Play as student starts the generated case with debug off and keeps the picker mode (#168)", async () => {
    const lab = fakeLab();
    const api = fakeApi(lab);
    await renderApp(api);
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Generate (replay, free)" }));
    const card = await screen.findByRole("article", { name: "Case card" });
    await userEvent.click(within(card).getByRole("button", { name: "Play as student" }));
    expect(await screen.findByRole("heading", { name: "Patient Interview" })).toBeTruthy();
    expect(api.createSession).toHaveBeenCalledWith({ caseId: "gen-angina-stable-r0-s7", personaId: "P-generated", mode: "text", debug: false });
  });

  it("shows a readable message for a replay cache miss", async () => {
    const lab = fakeLab({
      generate: vi.fn(async () => {
        throw new ApiRequestError(409, "not_in_replay_cache", "not_in_replay_cache", { message: "This combination is not in the replay cache; live generation is off." });
      }),
    });
    await renderApp(fakeApi(lab));
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Generate (replay, free)" }));
    expect((await screen.findByRole("alert")).textContent).toContain("not in the replay cache");
  });
});

describe("Case lab UX", () => {
  it("opens on the first cached combination, lists ready rows first and shows an empty result state", async () => {
    const lab = fakeLab();
    await renderApp(fakeApi(lab));
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await screen.findByRole("region", { name: "Constraint checks" });
    expect(lab.explain).toHaveBeenCalledWith({ disease: "angina-stable", row: 0, seed: 7 });
    expect((screen.getByLabelText("Persona row") as HTMLSelectElement).value).toBe("0");
    expect((screen.getByLabelText("Seed") as HTMLInputElement).value).toBe("7");
    const options = within(screen.getByLabelText("Persona row")).getAllByRole("option").map((o) => o.textContent ?? "");
    expect(options[0]).toContain("Row 0");
    expect(options[0]).toContain("✓ ready");
    expect(options[1]).toContain("Row 2");
    expect(options[1]).toContain("✓ ready");
    expect(options[2]).toContain("Row 1");
    expect(options[2]).not.toContain("ready");
    expect(options[options.length - 1]).toContain("Seeded random");
    expect(screen.getByText("Generate to see the case.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector('.lab__stepi[aria-current="step"]')?.textContent).toContain("Generate");
  });

  it("shows a calm note instead of a red banner and disables Generate for a combination that is not cached", async () => {
    await renderApp(fakeApi(fakeLab()));
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await screen.findByRole("region", { name: "Constraint checks" });
    await userEvent.selectOptions(screen.getByLabelText("Persona row"), "random");
    expect(await screen.findByText(/Not in the replay cache/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", { name: /generate/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("does not stay on Generating when the seed is edited while a generate is in flight", async () => {
    let release: (() => void) | undefined;
    const lab = fakeLab({ generate: vi.fn(() => new Promise<typeof GENERATED>((resolve) => (release = () => resolve(GENERATED)))) });
    await renderApp(fakeApi(lab));
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Generate (replay, free)" }));
    expect(await screen.findByRole("button", { name: /generating/i })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Seed"), "1");
    release?.();
    await waitFor(() => expect(screen.queryByRole("button", { name: /generating/i })).toBeNull());
  });

  it("sets the form with one click on a ready chip", async () => {
    const lab = fakeLab();
    await renderApp(fakeApi(lab));
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await screen.findByRole("region", { name: "Constraint checks" });
    await userEvent.selectOptions(screen.getByLabelText("Persona row"), "1");
    await userEvent.click(screen.getByRole("button", { name: /row 2 \(seed 7\)/ }));
    expect((screen.getByLabelText("Persona row") as HTMLSelectElement).value).toBe("2");
    expect(lab.explain).toHaveBeenLastCalledWith({ disease: "angina-stable", row: 2, seed: 7 });
  });
});

describe("check titles and summaries", () => {
  it("maps known ids, prettifies unknown ones and shortens messages", () => {
    expect(checkTitle("C-male-below-threshold")).toBe("Age score (men ≤ 54)");
    expect(checkTitle("timeline.smoking.start")).toBe("Smoking start");
    expect(checkTitle("timeline.hypertension")).toBe("Hypertension onset");
    expect(checkTitle("C-some-new-check")).toBe("Some new check");
    expect(checkSummary("row 0: 58-year-old man, person is 58 (hard) → ok")).toBe("person is 58 → ok");
    expect(checkSummary("x [too young] → rejected")).toBe("too young");
  });
});
