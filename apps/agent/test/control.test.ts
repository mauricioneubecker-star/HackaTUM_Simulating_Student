import { describe, expect, it, vi } from "vitest";
import { handleControlText } from "../src/control.js";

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
