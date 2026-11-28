import { describe, expect, it, vi } from "vitest";
import { parseControlMessage, parseDispatchMetadata } from "../src/protocol.js";

const meta = { sessionId: "s1", caseId: "angina-stable-001", personaId: "P-downplayer", debug: false };

describe("parseDispatchMetadata", () => {
  it("parses valid metadata, with and without pipeline", () => {
    expect(parseDispatchMetadata(JSON.stringify(meta))).toEqual(meta);
    expect(parseDispatchMetadata(JSON.stringify({ ...meta, pipeline: "cascade" })).pipeline).toBe("cascade");
  });

  it("throws on bad JSON and bad shapes", () => {
    expect(() => parseDispatchMetadata("{nope")).toThrow(/not valid JSON/);
    expect(() => parseDispatchMetadata(JSON.stringify({ ...meta, personaId: "downplayer" }))).toThrow(/invalid dispatch/);
    expect(() => parseDispatchMetadata(JSON.stringify({ ...meta, debug: "yes" }))).toThrow();
    expect(() => parseDispatchMetadata(JSON.stringify({ ...meta, pipeline: "x" }))).toThrow();
  });
});

describe("parseControlMessage", () => {
  it("parses the known messages", () => {
    expect(parseControlMessage('{"type":"end_session"}')).toEqual({ type: "end_session" });
    expect(parseControlMessage('{"type":"set_debug","debug":true}')).toEqual({ type: "set_debug", debug: true });
    for (const method of ["xray", "mri", "labs", "ecg"])
      expect(parseControlMessage(JSON.stringify({ type: "order", method }))).toEqual({ type: "order", method });
  });

  it("parses an order with a region; an unknown region is dropped with one log line, the order stays (#132)", () => {
    expect(parseControlMessage('{"type":"order","method":"mri","region":"lumbar_spine"}')).toEqual({ type: "order", method: "mri", region: "lumbar_spine" });
    const log = vi.fn();
    for (const region of ['"elbow"', "3", "null"]) {
      const msg = parseControlMessage(`{"type":"order","method":"mri","region":${region}}`, log);
      expect(msg).toEqual({ type: "order", method: "mri" });
      expect(msg && "region" in msg).toBe(false);
    }
    expect(log).toHaveBeenCalledTimes(3);
    expect(log.mock.calls[0]?.[0]).toMatch(/region "elbow"/);
    // an unknown method still drops the whole message
    expect(parseControlMessage('{"type":"order","method":"ct","region":"chest"}', log)).toBeUndefined();
  });

  it("drops an order with an unknown or missing method, logging once each (#77)", () => {
    const log = vi.fn();
    expect(parseControlMessage('{"type":"order","method":"ct"}', log)).toBeUndefined();
    expect(parseControlMessage('{"type":"order"}', log)).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]?.[0]).toMatch(/"order"/);
  });

  it("returns undefined for malformed JSON, logging once", () => {
    const log = vi.fn();
    expect(parseControlMessage("{", log)).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("ignores an unknown type with one log line and never throws", () => {
    const log = vi.fn();
    expect(parseControlMessage('{"type":"exam","examId":"X-1"}', log)).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(parseControlMessage("null")).toBeUndefined();
    expect(parseControlMessage('{"type":"set_debug"}')).toBeUndefined();
  });
});
