// @vitest-environment jsdom-web
/** T-CM38 (#67): tutor case file panel renders the case and updates fact stage chips from the latest snapshot. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { CaseDebug } from "@vip/shared";
import { CaseFilePanel } from "../src/components/CaseFilePanel.js";
import { toStateEvent } from "../src/protocol/parse.js";
import type { TurnDebugEvent } from "../src/state/session.js";

afterEach(cleanup);

const CASE: CaseDebug = {
  caseId: "c1",
  doorNote: "55-year-old with chest pain",
  chiefComplaint: "Chest tightness",
  persona: {
    personaId: "P-downplayer", name: "Frank", age: 55, sex: "male", biography: "Retired driver", style: "stoic_minimiser",
    verbosity: "terse", disclosurePolicy: "minimising", rapportStart: 0.3, opener: "Hello.", mood: "tense",
  },
  facts: [
    {
      id: "F-alcohol", category: "social.alcohol", relevance: "key", reveal: "specific_question",
      triggers: ["specific_question:alcohol"], lay: "A few beers.", vague: "Not much.", truth: "30 units a week",
      untruth: { kind: "lie", stated: "Two beers", resolveTriggers: ["points_out_discrepancy"] },
    },
    { id: "F-pain", category: "symptom", relevance: "key", lay: "Tight chest.", truth: "Exertional angina", body: { region: "chest", felt: "Tight" } },
  ],
  ice: [{ id: "I-idea", type: "idea", text: "Pulled muscle", reveal: "rapport", unlock: ["rapport>=0.6"] }],
  pertinentNegatives: ["No fever"],
};

/**
 * Minimal turn_debug event with a snapshot.
 * @param stage Stage of F-alcohol.
 * @param released Whether I-idea is released.
 * @returns Event.
 */
function ev(stage: string, released: boolean): TurnDebugEvent {
  return { type: "turn_debug", snapshot: { facts: { "F-alcohol": { stage } }, ice: { "I-idea": { released } } } } as unknown as TurnDebugEvent;
}

describe("CaseFilePanel", () => {
  it("renders door note, persona, facts with reveal / triggers / lay / truth / untruth, ICE and negatives", () => {
    const { container } = render(<CaseFilePanel caseDebug={CASE} events={[]} />);
    const text = container.textContent ?? "";
    for (const s of ["55-year-old with chest pain", "Frank", "F-alcohol", "social.alcohol", "key", "specific_question:alcohol", "A few beers.", "30 units a week", "Two beers", "points_out_discrepancy", "chest: Tight", "I-idea", "rapport>=0.6", "No fever"]) {
      expect(text).toContain(s);
    }
    expect(screen.getByTestId("stage-F-alcohol").textContent).toBe("hidden");
    expect(screen.getByTestId("ice-I-idea").textContent).toBe("not released");
  });

  it("the stage chip and ICE flag follow the latest snapshot", () => {
    const { rerender } = render(<CaseFilePanel caseDebug={CASE} events={[ev("vague", false)]} />);
    expect(screen.getByTestId("stage-F-alcohol").textContent).toBe("vague");
    rerender(<CaseFilePanel caseDebug={CASE} events={[ev("vague", false), ev("full", true)]} />);
    expect(screen.getByTestId("stage-F-alcohol").textContent).toBe("full");
    expect(screen.getByTestId("stage-F-pain").textContent).toBe("hidden");
    expect(screen.getByTestId("ice-I-idea").textContent).toBe("released");
  });

  it("shows a placeholder before case_debug arrives", () => {
    render(<CaseFilePanel caseDebug={null} events={[]} />);
    expect(screen.getByText("No case data yet.")).toBeTruthy();
  });
});

describe("parse case_debug", () => {
  it("accepts a well-formed event and rejects a malformed one", () => {
    const warn = () => {};
    expect(toStateEvent({ type: "case_debug", case: CASE }, warn)).toMatchObject({ type: "case_debug" });
    expect(toStateEvent({ type: "case_debug", case: { facts: 1 } }, warn)).toBeUndefined();
  });

  it("#140: shows each learning objective with its linked ids and fact text; none without objectives", () => {
    const withObjectives: CaseDebug = {
      ...CASE,
      objectives: [
        { id: "obj-cv", text: "cardiovascular risk factors", kind: "history", evidence: { facts: ["F-alcohol"], negatives: ["No fever"] } },
        { id: "obj-ice", text: "explore ICE", kind: "communication", evidence: { ice: ["I-idea"], comm: ["emotional_cues"] } },
        { id: "obj-1", text: "plain objective", kind: "history", evidence: {} },
      ],
    };
    render(<CaseFilePanel caseDebug={withObjectives} events={[]} />);
    const cv = screen.getByTestId("objective-obj-cv").textContent ?? "";
    for (const s of ["obj-cv", "history", "cardiovascular risk factors", "F-alcohol", "30 units a week", "No fever"]) expect(cv).toContain(s);
    const ice = screen.getByTestId("objective-obj-ice").textContent ?? "";
    for (const s of ["communication", "I-idea", "emotional_cues"]) expect(ice).toContain(s);
    expect(screen.getByTestId("objective-obj-1").textContent).toContain("Not auto-scored");
    cleanup();
    render(<CaseFilePanel caseDebug={CASE} events={[]} />);
    expect(screen.queryByText("Learning objectives")).toBeNull();
  });
});
