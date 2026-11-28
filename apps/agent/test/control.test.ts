import { describe, expect, it, vi } from "vitest";
import { handleControlText, stopSessionOnEnd } from "../src/control.js";
import { endReasonOfClose } from "../src/pipelines/cascade/index.js";

describe("handleControlText", () => {
  it("applies end_session to the encounter and calls onEnd", () => {
    const control = vi.fn();
    const onEnd = vi.fn();
    expect(handleControlText('{"type":"end_session"}', { control }, { onEnd })).toBe(true);
    expect(control).toHaveBeenCalledWith({ type: "end_session" });
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("applies set_debug without onEnd", () => {
    const control = vi.fn();
    const onEnd = vi.fn();
    handleControlText('{"type":"set_debug","debug":true}', { control }, { onEnd });
    expect(control).toHaveBeenCalledWith({ type: "set_debug", debug: true });
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("ignores unknown types and garbage, logging", () => {
    const control = vi.fn();
    const log = vi.fn();
    expect(handleControlText('{"type":"exam","examId":"X"}', { control }, { log })).toBe(false);
    expect(handleControlText("not json", { control }, { log })).toBe(false);
    expect(control).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(2);
  });
});

describe("stopSessionOnEnd", () => {
  it("review #3: shuts the voice session down on session_ended (drains only for an end trigger)", () => {
    const shutdown = vi.fn();
    const listener = stopSessionOnEnd(() => ({ shutdown }));
    listener({ kind: "state", event: { type: "patient_emotion", turn: 1, emotion: "calm", intensity: 0.2 } });
    expect(shutdown).not.toHaveBeenCalled();
    listener({ kind: "state", event: { type: "session_ended", reason: "end_trigger" } });
    expect(shutdown).toHaveBeenLastCalledWith({ drain: true, reason: "vip_end_trigger" });
    listener({ kind: "state", event: { type: "session_ended", reason: "user" } });
    expect(shutdown).toHaveBeenLastCalledWith({ drain: false, reason: "vip_user" });
  });

  it("review #3: does nothing while no session exists yet", () => {
    const listener = stopSessionOnEnd(() => undefined);
    expect(() => listener({ kind: "state", event: { type: "session_ended", reason: "user" } })).not.toThrow();
  });
});

describe("endReasonOfClose", () => {
  it("review #3: maps LiveKit's close reason instead of always 'user'", () => {
    expect(endReasonOfClose({ reason: "error", error: null })).toBe("error");
    expect(endReasonOfClose({ reason: "participant_disconnected", error: new Error("x") })).toBe("error");
    expect(endReasonOfClose({ reason: "participant_disconnected", error: null })).toBe("user");
    expect(endReasonOfClose({ reason: "vip_end_trigger", error: null })).toBe("user");
  });
});
