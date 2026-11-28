/**
 * Consistency checks of the golden protocol fixtures (@vip/shared/testing) that T-CM5 builds against.
 */
import { describe, expect, it } from "vitest";
import type { TextTurnEvent } from "@vip/shared";
import {
  FIXTURE_CASES,
  FIXTURE_PATIENT_BODY,
  FIXTURE_TEXT_OPEN_TURN,
  FIXTURE_TEXT_STUDENT_TURN,
  FIXTURE_VOICE_TURN,
} from "@vip/shared/testing";

/**
 * Concatenate the patient_delta texts of one turn.
 * @param events SSE events of one turn.
 * @returns The streamed text.
 */
function deltas(events: TextTurnEvent[]): string {
  return events.map((e) => (e.type === "patient_delta" ? e.text : "")).join("");
}

describe("protocol fixtures", () => {
  it.each([
    ["open", FIXTURE_TEXT_OPEN_TURN],
    ["student", FIXTURE_TEXT_STUDENT_TURN],
  ])("%s turn: deltas concatenate to patient_done.text; emotion comes first", (_name, events) => {
    const done = events.find((e) => e.type === "patient_done");
    expect(done?.type === "patient_done" && done.text).toBe(deltas(events));
    const firstDelta = events.findIndex((e) => e.type === "patient_delta");
    const emotion = events.findIndex((e) => e.type === "state" && e.event.type === "patient_emotion");
    expect(emotion).toBeGreaterThanOrEqual(0);
    expect(emotion).toBeLessThan(firstDelta);
  });

  it("student-mode events carry no debug data", () => {
    const student = [...FIXTURE_TEXT_OPEN_TURN, ...FIXTURE_VOICE_TURN.filter((e) => e.type === "session_ended")];
    const json = JSON.stringify(student);
    expect(json).not.toMatch(/"F-|"snapshot"|"turn_debug"/);
    expect(JSON.stringify(FIXTURE_CASES)).not.toMatch(/truth|"facts"|conditions/);
  });

  it("patient_body sample: one point per region, no ids or stage names", () => {
    const regions = FIXTURE_PATIENT_BODY.points.map((p) => p.region);
    expect(new Set(regions).size).toBe(regions.length);
    expect(JSON.stringify(FIXTURE_PATIENT_BODY)).not.toMatch(/F-|hidden|vague|full|untruth|corrected/);
  });
});
