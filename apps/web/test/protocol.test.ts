/**
 * Lenient protocol parsers (src/protocol/parse.ts): CONTRACTS §2 "Forward compatibility" and §4.
 * Unknown or malformed messages are ignored and logged once, never thrown.
 */
import { describe, expect, it, vi } from "vitest";
import {
  FIXTURE_TEXT_OPEN_TURN,
  FIXTURE_TEXT_STUDENT_TURN,
  FIXTURE_VOICE_TURN,
} from "@vip/shared/testing";
import {
  BODY_REGIONS,
  EMOTION_LABELS,
  createWarnOnce,
  parseStateEvent,
  parseTextTurnEvent,
  toStateEvent,
} from "../src/protocol/parse.js";

describe("parseTextTurnEvent", () => {
  it("round-trips every text fixture event", () => {
    for (const event of [...FIXTURE_TEXT_OPEN_TURN, ...FIXTURE_TEXT_STUDENT_TURN]) {
      expect(parseTextTurnEvent(JSON.stringify(event), vi.fn())).toEqual(event);
    }
  });

  it("returns undefined for malformed JSON without throwing", () => {
    const warn = vi.fn();
    expect(parseTextTurnEvent("{not json", warn)).toBeUndefined();
    expect(parseTextTurnEvent("", warn)).toBeUndefined();
    expect(parseTextTurnEvent("null", warn)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("ignores an unknown top-level type and warns once for two calls", () => {
    const sink = vi.fn();
    const warn = createWarnOnce(sink);
    const text = JSON.stringify({ type: "exam_result", value: 1 });
    expect(parseTextTurnEvent(text, warn)).toBeUndefined();
    expect(parseTextTurnEvent(text, warn)).toBeUndefined();
    expect(sink).toHaveBeenCalledTimes(1);
  });

  it("ignores an unknown state event type inside a text event", () => {
    const sink = vi.fn();
    const warn = createWarnOnce(sink);
    const text = JSON.stringify({ type: "state", event: { type: "exam_result" } });
    expect(parseTextTurnEvent(text, warn)).toBeUndefined();
    expect(parseTextTurnEvent(text, warn)).toBeUndefined();
    expect(sink).toHaveBeenCalledTimes(1);
  });

  it("keeps extra fields of a known event", () => {
    const parsed = parseTextTurnEvent(JSON.stringify({ type: "patient_delta", text: "Hi", extra: 42 }), vi.fn());
    expect(parsed).toEqual({ type: "patient_delta", text: "Hi", extra: 42 });
  });

  it("rejects a known type with a missing field the UI reads", () => {
    const warn = vi.fn();
    expect(parseTextTurnEvent(JSON.stringify({ type: "patient_delta" }), warn)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe("parseStateEvent / toStateEvent", () => {
  it("round-trips every voice fixture event", () => {
    for (const event of FIXTURE_VOICE_TURN) {
      expect(parseStateEvent(JSON.stringify(event), vi.fn())).toEqual(event);
    }
  });

  it("drops a patient_emotion with an unknown label and warns", () => {
    const warn = vi.fn();
    expect(toStateEvent({ type: "patient_emotion", turn: 1, emotion: "ecstatic", intensity: 0.5 }, warn)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("clamps the emotion intensity to 0..1", () => {
    const high = toStateEvent({ type: "patient_emotion", turn: 1, emotion: "sad", intensity: 1.7 }, vi.fn());
    const low = toStateEvent({ type: "patient_emotion", turn: 1, emotion: "sad", intensity: -3 }, vi.fn());
    expect(high).toMatchObject({ intensity: 1 });
    expect(low).toMatchObject({ intensity: 0 });
  });

  it("returns undefined for malformed JSON without throwing", () => {
    expect(parseStateEvent("]", vi.fn())).toBeUndefined();
  });

  it("rejects a turn_debug without the commit or release lists the tutor view reads", () => {
    const full = FIXTURE_TEXT_STUDENT_TURN.find((e) => e.type === "state" && e.event.type === "turn_debug");
    if (full?.type !== "state" || full.event.type !== "turn_debug") throw new Error("fixture has no turn_debug");
    const event = full.event;
    expect(toStateEvent(event, vi.fn())).toEqual(event);

    const warn = vi.fn();
    const { commit: _commit, ...withoutCommit } = event;
    expect(toStateEvent(withoutCommit, warn)).toBeUndefined();
    expect(warn).toHaveBeenCalledWith("invalid_state:turn_debug", withoutCommit);
    const { released: _released, ...debugWithoutReleased } = event.debug;
    expect(toStateEvent({ ...event, debug: debugWithoutReleased }, vi.fn())).toBeUndefined();
    expect(toStateEvent({ ...event, commit: { ...event.commit, iceRevealed: null } }, vi.fn())).toBeUndefined();
  });

  it("accepts a patient_body event (voice and text) and keeps its points", () => {
    const event = {
      type: "patient_body",
      turn: 2,
      points: [
        { region: "chest", felt: ["Like a tight band round my chest", "Only when I'm moving"] },
        { region: "left_arm", felt: ["Sometimes it goes down into my left arm"] },
      ],
    };
    expect(parseStateEvent(JSON.stringify(event), vi.fn())).toEqual(event);
    expect(parseTextTurnEvent(JSON.stringify({ type: "state", event }), vi.fn())).toEqual({ type: "state", event });
    expect(toStateEvent({ type: "patient_body", turn: 3, points: [] }, vi.fn())).toEqual({ type: "patient_body", turn: 3, points: [] });
  });

  it("rejects a patient_body whose points are not an array, warning once", () => {
    const sink = vi.fn();
    const warn = createWarnOnce(sink);
    expect(toStateEvent({ type: "patient_body", turn: 1 }, warn)).toBeUndefined();
    expect(toStateEvent({ type: "patient_body", turn: 1, points: { region: "chest" } }, warn)).toBeUndefined();
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink.mock.calls[0]?.[0]).toBe("invalid_state:patient_body");
  });

  it("drops body points with an unknown region or a malformed felt list, keeps the rest, warns once", () => {
    const sink = vi.fn();
    const warn = createWarnOnce(sink);
    const good = { region: "chest", felt: ["Tight"] };
    const bad = [
      { region: "foot", felt: ["Sore"] },
      { region: "chest", felt: "Tight" },
      { region: "chest", felt: ["Tight", 3] },
      { felt: ["Tight"] },
      "chest",
      null,
    ];
    const event = toStateEvent({ type: "patient_body", turn: 1, points: [...bad, good] }, warn);
    expect(event).toEqual({ type: "patient_body", turn: 1, points: [good] });
    expect(toStateEvent({ type: "patient_body", turn: 2, points: bad }, warn)).toEqual({ type: "patient_body", turn: 2, points: [] });
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink.mock.calls[0]?.[0]).toBe("invalid_body_point");
  });

  it("knows the ten body regions of the shared case schema", () => {
    expect([...BODY_REGIONS].sort()).toEqual(
      ["abdomen", "back", "chest", "head", "left_arm", "left_leg", "neck", "pelvis", "right_arm", "right_leg"],
    );
  });

  it("knows all eight emotion labels", () => {
    expect([...EMOTION_LABELS].sort()).toEqual(
      ["anxious", "calm", "embarrassed", "guarded", "in_pain", "irritated", "relieved", "sad"],
    );
  });
});
