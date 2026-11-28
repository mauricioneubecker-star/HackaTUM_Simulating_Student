/**
 * Lenient protocol parsers (src/protocol/parse.ts): CONTRACTS §2 "Forward compatibility" and §4.
 * Unknown or malformed messages are ignored and logged once, never thrown.
 */
import { describe, expect, it, vi } from "vitest";
import {
  FIXTURE_DIAGNOSTIC_EVENT,
  FIXTURE_DIAGNOSTIC_RESULTS,
  FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE,
  FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION,
  FIXTURE_PATIENT_BODY,
  FIXTURE_TEXT_OPEN_TURN,
  FIXTURE_TEXT_STUDENT_TURN,
  FIXTURE_VOICE_TURN,
} from "@vip/shared/testing";
import { DIAGNOSTIC_IMAGE_PATH, IMAGING_REGIONS as SHARED_IMAGING_REGIONS } from "@vip/shared";
import {
  BODY_REGIONS,
  DIAGNOSTIC_IMAGE_URL_RE,
  EMOTION_LABELS,
  IMAGING_REGIONS,
  ORDER_METHODS,
  createWarnOnce,
  parseStateEvent,
  parseTextTurnEvent,
  toDiagnosticResult,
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
    const event = FIXTURE_PATIENT_BODY;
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

  it("knows all twelve emotion labels (#94: neutral + Anam's 11 cues)", () => {
    expect([...EMOTION_LABELS].sort()).toEqual(
      ["angry", "concerned", "curious", "distressed", "happy", "laughter", "neutral", "playful", "sad", "supportive", "surprised", "warm"],
    );
  });
});

describe("diagnostic results (OD-10, #78)", () => {
  it("diagnostic_result: valid labs / report / unavailable results pass unchanged", () => {
    for (const result of Object.values(FIXTURE_DIAGNOSTIC_RESULTS)) {
      const warn = vi.fn();
      expect(toDiagnosticResult(result, warn)).toEqual(result);
      expect(parseStateEvent(JSON.stringify({ type: "diagnostic_result", result }), warn)).toEqual({
        type: "diagnostic_result",
        result,
      });
      expect(warn).not.toHaveBeenCalled();
    }
    expect(parseStateEvent(JSON.stringify(FIXTURE_DIAGNOSTIC_EVENT), vi.fn())).toEqual(FIXTURE_DIAGNOSTIC_EVENT);
  });

  it("arrives inside a text-mode state event too", () => {
    const event = { type: "state", event: FIXTURE_DIAGNOSTIC_EVENT };
    expect(parseTextTurnEvent(JSON.stringify(event), vi.fn())).toEqual(event);
  });

  it("lab rows keep only name, value, unit, ref (an extra abnormal or flag key is dropped)", () => {
    const warn = vi.fn();
    const result = toDiagnosticResult(
      {
        method: "labs",
        available: true,
        title: "Panel",
        severity: "high",
        labs: [
          { name: "Sodium", value: 150, unit: "mmol/L", ref: "135-145", abnormal: true, flag: "H" },
          { name: "Dipstick", value: "negative", unit: "", ref: "negative" },
        ],
      },
      warn,
    );
    expect(result).toEqual({
      method: "labs",
      available: true,
      title: "Panel",
      labs: [
        { name: "Sodium", value: 150, unit: "mmol/L", ref: "135-145" },
        { name: "Dipstick", value: "negative", unit: "", ref: "negative" },
      ],
    });
    expect(Object.keys(result!.labs![0]!)).toEqual(["name", "value", "unit", "ref"]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("report keeps only findings and impression", () => {
    const result = toDiagnosticResult(
      { method: "xray", available: true, report: { findings: "F", impression: "I", grade: "bad" } },
      vi.fn(),
    );
    expect(result).toEqual({ method: "xray", available: true, report: { findings: "F", impression: "I" } });
  });

  it("unknown method, missing available, non-array labs, bad rows or report: undefined plus a warn", () => {
    const bad: unknown[] = [
      null,
      "labs",
      { method: "ct", available: true },
      { method: "labs" },
      { method: "labs", available: "yes" },
      { method: "labs", available: true, labs: "Sodium 139" },
      { method: "labs", available: true, labs: [{ name: "Sodium", value: 139, unit: "mmol/L" }] },
      { method: "labs", available: true, labs: [{ name: "Sodium", value: { v: 1 }, unit: "mmol/L", ref: "x" }] },
      { method: "labs", available: true, title: 3 },
      { method: "xray", available: true, report: "text" },
      { method: "xray", available: true, report: { impression: "x" } },
      { method: "xray", available: true, report: { findings: "x", impression: 2 } },
    ];
    for (const value of bad) {
      const warn = vi.fn();
      expect(toDiagnosticResult(value, warn), JSON.stringify(value)).toBeUndefined();
      expect(warn).toHaveBeenCalled();
    }
    const warn = vi.fn();
    expect(parseStateEvent(JSON.stringify({ type: "diagnostic_result", result: { method: "ct" } }), warn)).toBeUndefined();
    expect(parseStateEvent(JSON.stringify({ type: "diagnostic_result" }), warn)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("knows the four diagnostic methods of the shared case schema", () => {
    expect([...ORDER_METHODS].sort()).toEqual(["ecg", "labs", "mri", "xray"]);
  });
});

describe("diagnostic results with region and image (#133)", () => {
  it("keeps region and image (url, attribution) and nothing else of the image", () => {
    const warn = vi.fn();
    expect(toDiagnosticResult(FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION, warn)).toEqual(FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION);
    expect(toDiagnosticResult(FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE, warn)).toEqual(FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE);
    const extra = { ...FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE, image: { ...FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.image, normal: true, sourceUrl: "x" } };
    expect(toDiagnosticResult(extra, warn)?.image).toEqual(FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.image);
    expect(warn).not.toHaveBeenCalled();
  });

  it("drops an image whose url is not /api/diagnostic-images/ib-<hex>, or a malformed image, and keeps the report", () => {
    const urls = [
      "https://evil.example/api/diagnostic-images/ib-7c2e",
      "//evil.example/api/diagnostic-images/ib-7c2e",
      "/api/diagnostic-images/ib-7c2e/../../sessions",
      "/api/diagnostic-images/pneumonia",
      "/cases/images/ib-7c2e.jpg",
      "javascript:alert(1)",
    ];
    const images: unknown[] = [...urls.map((url) => ({ url, attribution: "A, CC0" })), { url: "/api/diagnostic-images/ib-7c2e" }, "x", null];
    for (const image of images) {
      const warn = vi.fn();
      const got = toDiagnosticResult({ ...FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION, image }, warn);
      expect(got, JSON.stringify(image)).toEqual(FIXTURE_DIAGNOSTIC_RESULT_WITH_REGION);
      expect(warn).toHaveBeenCalledWith("invalid_diagnostic_image", image);
    }
  });

  it("drops an unknown region and keeps the result", () => {
    const warn = vi.fn();
    const got = toDiagnosticResult({ ...FIXTURE_DIAGNOSTIC_RESULTS.xray, region: "shoulder" }, warn);
    expect(got).toEqual(FIXTURE_DIAGNOSTIC_RESULTS.xray);
    expect(warn).toHaveBeenCalledWith("invalid_diagnostic_region", "shoulder");
  });

  it("labs / ECG results keep neither region nor image", () => {
    const warn = vi.fn();
    const img = FIXTURE_DIAGNOSTIC_RESULT_WITH_IMAGE.image;
    expect(toDiagnosticResult({ ...FIXTURE_DIAGNOSTIC_RESULTS.labs, region: "chest", image: img }, warn)).toEqual(FIXTURE_DIAGNOSTIC_RESULTS.labs);
    expect(toDiagnosticResult({ ...FIXTURE_DIAGNOSTIC_RESULTS.ecg, region: "chest", image: img }, warn)).toEqual(FIXTURE_DIAGNOSTIC_RESULTS.ecg);
  });

  it("matches the shared IMAGING_REGIONS and DIAGNOSTIC_IMAGE_PATH", () => {
    expect([...IMAGING_REGIONS].sort()).toEqual([...SHARED_IMAGING_REGIONS].sort());
    expect(DIAGNOSTIC_IMAGE_URL_RE.test(`${DIAGNOSTIC_IMAGE_PATH}ib-7c2e`)).toBe(true);
  });
});
