// @vitest-environment jsdom-web
/** Scripted student (#205): the control (text send / voice teleprompter), the Case lab panel and the session wiring. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaseFactoryGenerateResponse, HealthResponse } from "@vip/shared";
import { FIXTURE_CASES, FIXTURE_TEXT_OPEN_TURN } from "@vip/shared/testing";
import { App } from "../src/App.js";
import { ScriptedStudentControl } from "../src/components/ScriptedStudentControl.js";
import { ScriptedStudentPanel } from "../src/components/ScriptedStudentPanel.js";
import type { ApiClient, CaseLabApi } from "../src/api/client.js";
import { SCRIPT, VARIANT_BASES } from "./caseLab.test.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("ScriptedStudentControl", () => {
  it("text: one click sends the next line and counts n/total; a refused send does not advance", async () => {
    const onSend = vi.fn<(t: string) => boolean>().mockReturnValueOnce(false).mockReturnValue(true);
    render(<ScriptedStudentControl script={SCRIPT} mode="text" disabled={false} onSend={onSend} />);
    const button = screen.getByRole("button", { name: "Scripted student: next line (1/3)" });
    expect(screen.getByText("free release")).toBeTruthy();
    await userEvent.click(button);
    expect(onSend).toHaveBeenLastCalledWith(SCRIPT.lines[0]!.text);
    // refused: still line 1
    expect(screen.getByRole("button", { name: "Scripted student: next line (1/3)" })).toBeTruthy();
    await userEvent.click(button);
    expect(await screen.findByRole("button", { name: "Scripted student: next line (2/3)" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /\(2\/3\)/ }));
    await userEvent.click(screen.getByRole("button", { name: /\(3\/3\)/ }));
    expect(onSend.mock.calls.map((c) => c[0]).slice(1)).toEqual(SCRIPT.lines.map((l) => l.text));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/script finished/)).toBeTruthy();
  });

  it("text: disabled while the patient answers", () => {
    render(<ScriptedStudentControl script={SCRIPT} mode="text" disabled onSend={vi.fn()} />);
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("voice: teleprompter shows the line and advances without sending", async () => {
    const onSend = vi.fn(() => true);
    render(<ScriptedStudentControl script={SCRIPT} mode="voice" disabled onSend={onSend} />);
    expect(screen.getByText(/Read aloud:/, { selector: "p" })).toBeTruthy();
    expect(screen.getByText(SCRIPT.lines[0]!.text)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /next line \(1\/3\)/ }));
    expect(screen.getByText(SCRIPT.lines[1]!.text)).toBeTruthy();
    expect(onSend).not.toHaveBeenCalled();
  });
});

/**
 * @param over Replacements.
 * @returns A lab client with only the calls of the panel.
 */
function panelLab(over: Partial<CaseLabApi> = {}): CaseLabApi {
  return {
    getVariantBases: vi.fn(async () => VARIANT_BASES),
    getScript: vi.fn(async (caseId, personaId) => ({ ...SCRIPT, caseId, personaId })),
    play: vi.fn(async (caseId) => ({ caseId, personaIds: ["P-generated"], summary: { caseId } })),
    ...over,
  } as unknown as CaseLabApi;
}

describe("ScriptedStudentPanel", () => {
  it("shows the script of the authored base with purpose chips and starts it in text", async () => {
    const lab = panelLab();
    const onPlay = vi.fn();
    render(<ScriptedStudentPanel lab={lab} generatedCaseId={null} voiceAvailable={false} onPlay={onPlay} />);
    const list = await screen.findByRole("list", { name: "Script lines" });
    expect(lab.getScript).toHaveBeenCalledWith("angina-stable-001", "P-frank");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("free release")).toBeTruthy();
    expect(within(list).getByText("Thank you, that's all for now.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /voice/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Play with script (text)" }));
    expect(onPlay).toHaveBeenCalledWith("angina-stable-001", "P-frank", undefined, false, { script: expect.objectContaining({ caseId: "angina-stable-001" }), mode: "text" });
  });

  it("offers the teleprompter start when voice is available", async () => {
    const onPlay = vi.fn();
    render(<ScriptedStudentPanel lab={panelLab()} generatedCaseId={null} voiceAvailable onPlay={onPlay} />);
    await screen.findByRole("list", { name: "Script lines" });
    await userEvent.click(screen.getByRole("button", { name: "Play with script (voice, teleprompter)" }));
    expect(onPlay.mock.calls[0]![4]).toMatchObject({ mode: "voice" });
  });

  it("uses the generated case when there is one", async () => {
    const lab = panelLab();
    render(<ScriptedStudentPanel lab={lab} generatedCaseId="gen-x-1" voiceAvailable={false} onPlay={vi.fn()} />);
    await waitFor(() => expect(lab.getScript).toHaveBeenCalledWith("gen-x-1", "P-generated"));
  });

  it("shows an error when the script cannot be loaded", async () => {
    const lab = panelLab({ getScript: vi.fn(async () => Promise.reject(new Error("boom"))) });
    render(<ScriptedStudentPanel lab={lab} generatedCaseId={null} voiceAvailable={false} onPlay={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
  });
});

const HEALTH_LAB: HealthResponse = { ok: true, engine: "fake", voice: false, debugAllowed: true, caseFactory: true };

/**
 * @param lab Lab client.
 * @returns A fake api whose text turns are recorded.
 */
function fakeApi(lab: CaseLabApi): ApiClient {
  return {
    getHealth: vi.fn(async () => HEALTH_LAB),
    getCases: vi.fn(async () => FIXTURE_CASES),
    createSession: vi.fn(async () => ({ mode: "text" as const, sessionId: "s1" })),
    streamTurn: vi.fn(async (_id, _req, onEvent) => {
      for (const e of FIXTURE_TEXT_OPEN_TURN) onEvent(e);
    }),
    endSession: vi.fn(async () => {}),
    setSessionDebug: vi.fn(async (_id: string, debug: boolean) => ({ debug })),
    getScore: vi.fn(async () => ({ pending: true as const })),
    order: vi.fn(),
    caseLab: lab,
  } as unknown as ApiClient;
}

const GENERATED = { caseId: "gen-x-1", card: { personaName: "T", age: 50, sex: "male", opener: "o", ice: [], review: "unreviewed" }, auditRounds: [], warnings: [], explain: { row: 0, accepted: true, enriched: true, constraints: [], text: "" }, row: 0, mode: "replay" } as unknown as CaseFactoryGenerateResponse;

/**
 * @returns A full lab fake for the app.
 */
function appLab(): CaseLabApi {
  const bases = { ...VARIANT_BASES, bases: [{ ...VARIANT_BASES.bases[0]!, personas: [{ ...VARIANT_BASES.bases[0]!.personas[0]!, personaId: "P-downplayer" as const }] }] };
  return panelLab({
    getVariantBases: vi.fn(async () => bases),
    getDiseases: vi.fn(async () => ({ diseases: [{ id: "angina-stable", label: "angina" }] })),
    getPersonOptions: vi.fn(async () => ({ caseId: "", personaId: "P-x" as const, options: [] })),
    getPersonas: vi.fn(async () => ({ rows: [{ index: 0, age: 58, sex: "male" as const, occupation: "x", place: "y", household: "z" }] })),
    getCached: vi.fn(async () => ({ combos: [{ disease: "angina-stable", row: 0, seed: 7, caseId: "gen-x-1" }] })),
    explain: vi.fn(async () => ({ row: 0, accepted: true, enriched: true, constraints: [], text: "" })),
    generate: vi.fn(async () => GENERATED),
    play: vi.fn(async (caseId) => ({
      caseId,
      personaIds: ["P-generated"],
      summary: { caseId, setting: "GP", doorNote: "d", review: "unreviewed", personas: [{ personaId: "P-generated", name: "T", age: 50, sex: "male", style: "neutral" }] },
    })),
  } as Partial<CaseLabApi>);
}

describe("Scripted student in a Case lab session", () => {
  it("tutor view: Play with script shows the control and one click sends the next line", async () => {
    localStorage.setItem("vip.debug", "1");
    window.history.pushState({}, "", "/?lab=1");
    const api = fakeApi(appLab());
    render(<App api={api} />);
    await screen.findByRole("radio", { name: /Frank Miller/ });
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await screen.findByRole("list", { name: "Script lines" });
    await userEvent.click(screen.getByRole("button", { name: "Play with script (text)" }));
    const next = await screen.findByRole("button", { name: /Scripted student: next line \(1\/3\)/ });
    await waitFor(() => expect((next as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(next);
    await waitFor(() => expect(api.streamTurn).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.streamTurn).mock.calls[1]![1]).toEqual({ kind: "student", text: SCRIPT.lines[0]!.text });
  });

  it("Play as student (tutor view off) carries no script", async () => {
    localStorage.setItem("vip.debug", "1");
    window.history.pushState({}, "", "/?lab=1");
    const api = fakeApi(appLab());
    render(<App api={api} />);
    await screen.findByRole("radio", { name: /Frank Miller/ });
    await userEvent.click(screen.getByRole("button", { name: /case lab/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Generate (replay, free)" }));
    const card = await screen.findByRole("article", { name: "Case card" });
    await userEvent.click(within(card).getByRole("button", { name: "Play as student" }));
    await screen.findByRole("heading", { name: "Patient Interview" });
    expect(screen.queryByRole("button", { name: /Scripted student/ })).toBeNull();
  });
});
