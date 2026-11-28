// @vitest-environment jsdom-web
/** Case lab page (#142, D-MN5): nav gate, explain panel, generate result card, Play starts a normal text session. */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryGenerateResponse, CaseFactoryPlayResponse, HealthResponse } from "@vip/shared";
import { FIXTURE_CASES, FIXTURE_TEXT_OPEN_TURN } from "@vip/shared/testing";
import { App } from "../src/App.js";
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
    getPersonas: vi.fn(async () => ({ rows: [{ index: 0, age: 58, sex: "male" as const, occupation: "Warendisponent", place: "Warendorf, NRW", household: "Paare mit Kind(ern)" }, { index: 1, age: 17, sex: "female" as const, occupation: "Schueler", place: "Hamm, NRW", household: "Paare mit Kind(ern)" }] })),
    explain: vi.fn(async (req) => ({
      row: req.row ?? 3,
      accepted: req.row !== 1,
      enriched: true,
      constraints: [
        { id: "C-adult-minimum", status: req.row === 1 ? ("reject" as const) : ("pass" as const), message: "person is 58 (hard) → ok" },
        { id: "C-weight", status: "warn" as const, message: "weighted x2", suggestion: "check" },
      ],
      text: "",
    })),
    generate: vi.fn(async () => GENERATED),
    play: vi.fn(async () => PLAY),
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
    expect(within(checks).getByText("C-adult-minimum", { exact: false })).toBeTruthy();
    expect(checks.querySelector(".score--good")).toBeTruthy();
    expect(checks.querySelector(".score--mid")).toBeTruthy();
    expect(lab.explain).toHaveBeenLastCalledWith({ disease: "angina-stable", row: 0, seed: 7 });

    // a rejected row blocks Generate
    await userEvent.selectOptions(screen.getByLabelText("Persona row"), "1");
    expect(await screen.findByText(/rejected/)).toBeTruthy();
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
    await userEvent.click(within(card).getByRole("button", { name: "Play" }));
    expect(lab.play).toHaveBeenCalledWith("gen-angina-stable-r0-s7");
    expect(await screen.findByRole("heading", { name: "Patient Interview" })).toBeTruthy();
    expect(api.createSession).toHaveBeenCalledWith({ caseId: "gen-angina-stable-r0-s7", personaId: "P-generated", mode: "text", debug: true });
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
