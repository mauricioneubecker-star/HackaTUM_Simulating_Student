import { describe, expect, it } from "vitest";
import type { EncounterEvent, TurnLogLine, VipStateEvent } from "@vip/shared";
import { forwardStateEvents } from "../src/control.js";

describe("forwardStateEvents", () => {
  it("forwards state events and never turn_logged", () => {
    const sent: VipStateEvent[] = [];
    const listener = forwardStateEvents((e) => sent.push(e));
    const state: EncounterEvent = { kind: "state", event: { type: "patient_emotion", turn: 1, emotion: "neutral", intensity: 0.2 } };
    const logged = { kind: "turn_logged", line: { turn: 1, because: "hidden" } as unknown as TurnLogLine } as EncounterEvent;
    listener(state);
    listener(logged);
    listener({ kind: "state", event: { type: "session_ended", reason: "user" } });
    expect(sent.map((e) => e.type)).toEqual(["patient_emotion", "session_ended"]);
    expect(JSON.stringify(sent)).not.toContain("hidden");
  });
});
