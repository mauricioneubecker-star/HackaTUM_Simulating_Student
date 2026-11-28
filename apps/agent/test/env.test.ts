import { describe, expect, it } from "vitest";
import { readAgentEnv } from "../src/env.js";

describe("readAgentEnv", () => {
  /** #81 / D-CM46: an unset or blank ENGINE defaults to the real engine. */
  it("defaults an unset or blank ENGINE to real (#81)", () => {
    expect(readAgentEnv({}).engine).toBe("real");
    expect(readAgentEnv({ ENGINE: "" }).engine).toBe("real");
  });

  it("keeps an explicit ENGINE=fake and rejects unknown values", () => {
    expect(readAgentEnv({ ENGINE: "fake" }).engine).toBe("fake");
    expect(() => readAgentEnv({ ENGINE: "gpt" })).toThrow();
  });
});
