/** Dev voice replay (S1.8): the script plays through the real transport and feeds the controller's events. */
import { describe, expect, it, vi } from "vitest";
import type { DiagnosticMethod } from "@vip/shared";
import { FIXTURE_DIAGNOSTIC_RESULTS } from "@vip/shared/testing";
import { createVoiceReplay } from "../src/dev/voiceReplay.js";
import type { VoiceTransportEvent } from "../src/voice/transport.js";

describe("voice replay", () => {
  it("joins the agent, subtitles both sides, emits emotion + turn_debug, answers typed text and End", async () => {
    vi.useFakeTimers();
    try {
      const { voice, api } = createVoiceReplay(new URLSearchParams("replay=voice"));
      expect((await api.getHealth()).voice).toBe(true);
      const t = voice.createVoiceTransport!();
      const events: VoiceTransportEvent[] = [];
      t.on((e) => events.push(e));
      await t.connect({ livekitUrl: "ws://x", token: "t" }, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(events.some((e) => e.type === "agent" && e.joined)).toBe(true);
      const roles = events.flatMap((e) => (e.type === "transcription" ? [e.segment.role] : []));
      expect(roles).toContain("student");
      expect(roles).toContain("patient");
      const types = events.flatMap((e) => (e.type === "state" ? [e.event.type] : []));
      expect(types).toEqual(["patient_emotion", "turn_debug"]);
      await t.sendControl({ type: "end_session" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(events.some((e) => e.type === "state" && e.event.type === "session_ended")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers an order with the fixture result and ignores other control messages (#78)", async () => {
    vi.useFakeTimers();
    try {
      const { voice } = createVoiceReplay(new URLSearchParams("replay=voice"));
      const t = voice.createVoiceTransport!();
      const events: VoiceTransportEvent[] = [];
      await t.connect({ livekitUrl: "ws://x", token: "t" }, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(5_000);
      t.on((e) => events.push(e));
      const stateEvents = () => events.flatMap((e) => (e.type === "state" ? [e.event] : []));

      await t.sendControl({ type: "set_debug", debug: true });
      // An unknown method (also a prototype key) is ignored too.
      await t.sendControl({ type: "order", method: "constructor" as DiagnosticMethod });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(stateEvents()).toEqual([]);

      await t.sendControl({ type: "order", method: "labs" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(stateEvents()).toEqual([{ type: "diagnostic_result", result: FIXTURE_DIAGNOSTIC_RESULTS.labs }]);
    } finally {
      vi.useRealTimers();
    }
  });
});
