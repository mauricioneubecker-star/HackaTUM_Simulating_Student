import { describe, expect, it, vi } from "vitest";
import { createEncounter, lookupDiagnostic } from "@vip/engine";
import type { LlmClient, OrderLogLine, TurnLogger, VipStateEvent } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { forwardStateEvents, handleControlText, stopSessionOnEnd } from "../src/control.js";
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

describe("vip.control order (#77)", () => {
  it("forwards a valid order to encounter.control", () => {
    const control = vi.fn();
    expect(handleControlText('{"type":"order","method":"ecg"}', { control })).toBe(true);
    expect(control).toHaveBeenCalledWith({ type: "order", method: "ecg" });
  });

  it("forwards an order with a region (#132)", () => {
    const control = vi.fn();
    expect(handleControlText('{"type":"order","method":"xray","region":"knee"}', { control })).toBe(true);
    expect(control).toHaveBeenCalledWith({ type: "order", method: "xray", region: "knee" });
  });

  it("drops an unknown region with a log line, the order is still forwarded (#132)", () => {
    const control = vi.fn();
    const log = vi.fn();
    expect(handleControlText('{"type":"order","method":"xray","region":"elbow"}', { control }, { log })).toBe(true);
    expect(control).toHaveBeenCalledWith({ type: "order", method: "xray" });
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/region "elbow"/));
  });

  it('drops method "ct" with a log line, never reaching the encounter', () => {
    const control = vi.fn();
    const log = vi.fn();
    expect(handleControlText('{"type":"order","method":"ct"}', { control }, { log })).toBe(false);
    expect(control).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledOnce();
  });

  it("drops an order after the session ended with a log line", () => {
    const control = vi.fn();
    const log = vi.fn();
    expect(handleControlText('{"type":"order","method":"labs"}', { control, ended: true }, { log })).toBe(false);
    expect(control).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/order "labs" after the session ended/));
  });

  it("a real Encounter publishes the result as diagnostic_result on vip.state, in student mode", () => {
    const caseFile = loadRepoCase("angina-stable-001");
    const engine = fakeEngineFactory.create({
      caseFile,
      personaId: "P-downplayer",
      llm: {} as LlmClient,
      config: { speakerModel: "none" },
      sessionId: "agent-order",
    });
    const orders: OrderLogLine[] = [];
    const logger: TurnLogger = { write: () => undefined, writeOrder: (l) => orders.push(l), close: async () => undefined };
    const encounter = createEncounter({ engine, caseFile, logger, mode: "voice", debug: false, allowDebug: false, models: { speaker: "template" } });
    const published: VipStateEvent[] = [];
    encounter.on(forwardStateEvents((e) => published.push(e)));
    handleControlText('{"type":"order","method":"ecg"}', encounter);
    expect(published).toEqual([{ type: "diagnostic_result", result: lookupDiagnostic(caseFile, "ecg") }]);
    expect(orders.map((o) => [o.mode, o.method])).toEqual([["voice", "ecg"]]);
    // #132: the region reaches the lookup and the order line.
    handleControlText('{"type":"order","method":"xray","region":"chest"}', encounter);
    expect(published[1]).toEqual({ type: "diagnostic_result", result: lookupDiagnostic(caseFile, "xray", "chest", { patientSex: "male" }) }); // P-downplayer is male (#194)
    expect(orders[1]).toMatchObject({ method: "xray", region: "chest", source: "button" });
    encounter.end("user");
    const log = vi.fn();
    expect(handleControlText('{"type":"order","method":"ecg"}', encounter, { log })).toBe(false);
    expect(published.map((e) => e.type)).toEqual(["diagnostic_result", "diagnostic_result", "session_ended"]);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe("stopSessionOnEnd", () => {
  it("review #3: shuts the voice session down on session_ended (drains only for an end trigger)", () => {
    const shutdown = vi.fn();
    const listener = stopSessionOnEnd(() => ({ shutdown }));
    listener({ kind: "state", event: { type: "patient_emotion", turn: 1, emotion: "neutral", intensity: 0.2 } });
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
